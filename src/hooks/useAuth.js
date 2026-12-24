// hooks/useAuth.js
import {
    EmailAuthProvider,
    deleteUser,
    linkWithCredential,
    onAuthStateChanged,
    signInAnonymously,
    signInWithEmailAndPassword,
    signOut as firebaseSignOut,
} from "firebase/auth";
import {
    arrayRemove,
    arrayUnion,
    deleteDoc,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    writeBatch,
} from "firebase/firestore";
import { useCallback, useEffect, useRef, useState } from "react";
import { auth, db } from "../data/firebase.js";

export const useAuth = () => {
  const [uid, setUid] = useState(null);
  const [profile, setProfile] = useState(null);
  //true while a profile is being fetched for the account now signed in. the profile arrives
  //after sign-in itself - onAuthStateChanged fetches it - and without this there was no way to
  //show that wait: the sign-in spinner stopped, the screen closed, and settings sat on the old
  //anonymous "Rider" profile until the real one landed a moment later
  const [profileLoading, setProfileLoading] = useState(true);
  //which account the listener is on, and which account's profile has finished loading - refs,
  //because the listener and waitForProfile read them outside of render
  const currentUid = useRef(null);
  const loadedUid = useRef(null);
  //signIn waiting for a particular account's profile, by uid
  const profileWaiters = useRef(new Map());
  //an anonymous rider is the normal state, not a lesser one. registering is optional and only
  //buys them the ability to get their favourites back on another phone
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [email, setEmail] = useState(null);

  //EFFECT 1: sign the user in anonymously if they aren't already, then load their firestore profile (or create one on first visit)
  useEffect(() => {
    console.log("AUTH: effect starting");
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      console.log("AUTH: onAuthStateChanged fired, user:", user?.uid ?? "null");
      if (!user) {
        console.log("AUTH: attempting anonymous sign-in...");
        signInAnonymously(auth)
          .then(() => console.log("AUTH: sign-in succeeded"))
          .catch((e) => console.error("AUTH: sign-in FAILED:", e));
        return;
      }

      //a different account from the one on screen: never show the last one's profile under
      //this one's name. signing up keeps the same uid (the anonymous account is upgraded), so
      //that path keeps its profile and does not flicker
      if (user.uid !== currentUid.current) {
        currentUid.current = user.uid;
        loadedUid.current = null;
        setProfile(null);
        setProfileLoading(true);
      }

      setUid(user.uid);
      setIsAnonymous(user.isAnonymous);
      setEmail(user.email ?? null);
      console.log("AUTH: fetching profile doc...");

      try {
        const userRef = doc(db, "users", user.uid);
        const snapshot = await getDoc(userRef);
        console.log("AUTH: profile doc fetched, exists:", snapshot.exists());

        if (snapshot.exists()) {
          setProfile(snapshot.data());
        } else {
          //a usable profile from the first launch. nothing is asked of the rider before they can
          //see a bus - naming yourself is something you opt into later, from settings
          const newProfile = {
            firstName: "Rider",
            lastName: null,
            userName: null,
            favoriteStops: [],
          };
          await setDoc(userRef, newProfile);
          setProfile(newProfile);
        }
        console.log("AUTH: profile set, done");
      } catch (e) {
        //offline or refused: the app still works on the account alone, so stop waiting rather
        //than leave a spinner up with nothing coming
        console.error("AUTH: profile load failed:", e);
      } finally {
        loadedUid.current = user.uid;
        setProfileLoading(false);
        const waiting = profileWaiters.current.get(user.uid) || [];
        profileWaiters.current.delete(user.uid);
        waiting.forEach((resolve) => resolve());
      }
    });

    return () => unsubscribe();
  }, []);

  //updates the user's display name in firestore and mirrors it in local state
  const setName = async ({ firstName, lastName, userName }) => {
    await updateDoc(doc(db, "users", uid), { firstName, lastName, userName });
    setProfile((prev) => ({ ...prev, firstName, lastName, userName }));
  };

  //takes ids out of the rider's favourites and puts others in, in firestore and then in local state.
  //which ids those are is worked out in FavoriteStopsContext, which knows the poles.
  //both go in one batch because firestore cannot remove from and add to the same list in one update,
  //and changing single entries leaves alone anything the rider's other phone has saved since
  const changeFavorites = useCallback(async ({ remove, add }) => {
    if (!uid) return;
    const userRef = doc(db, "users", uid);
    const batch = writeBatch(db);
    if (remove.length) batch.update(userRef, { favoriteStops: arrayRemove(...remove) });
    if (add.length) batch.update(userRef, { favoriteStops: arrayUnion(...add) });
    await batch.commit();

    //signing in as someone else while that was saving: these are not their favourites
    if (currentUid.current !== uid) return;
    setProfile((prev) => {
      if (!prev) return prev;
      const kept = (prev.favoriteStops || []).filter((id) => !remove.includes(id));
      return { ...prev, favoriteStops: [...kept, ...add.filter((id) => !kept.includes(id))] };
    });
  }, [uid]);

  //turns the anonymous account the rider already has into a real one. linkWithCredential keeps
  //the SAME uid, so their favourites and settings carry over untouched - creating a fresh
  //account instead would silently strand everything they'd saved
  const signUp = async ({ email: newEmail, password, firstName, lastName, userName }) => {
    if (!auth.currentUser) throw new Error("Still connecting — try again in a moment.");

    if (userName && (await isUsernameTaken(userName))) {
      throw new Error("That username's taken — try another.");
    }

    const credential = EmailAuthProvider.credential(newEmail, password);
    const result = await linkWithCredential(auth.currentUser, credential);

    //claim the name in the index. rules allow create but not update, so if someone took it
    //between the check above and here, this throws instead of silently stealing it from them
    if (userName) {
      try {
        await setDoc(doc(db, "usernames", usernameKey(userName)), {
          uid: result.user.uid,
        });
      } catch {
        throw new Error("That username was just taken — try another.");
      }
    }

    const details = {
      firstName: firstName || "Rider",
      lastName: lastName || null,
      userName: userName || null,
    };
    await updateDoc(doc(db, "users", result.user.uid), details);

    setProfile((prev) => ({ ...prev, ...details }));
    setIsAnonymous(false);
    setEmail(result.user.email ?? null);
  };

  //signing into an existing account swaps to that account's uid, so onAuthStateChanged reloads
  //its profile. the anonymous profile left behind belongs to this device, not to them, so it
  //is deliberately not merged in - doing so would overwrite the favourites they signed in for
  //resolves once this account's profile has loaded, or after a timeout - a slow connection must
  //not leave the sign-in spinner up forever, and the profile still lands whenever it arrives
  const waitForProfile = (forUid, timeoutMs = 10000) => new Promise((resolve) => {
    if (loadedUid.current === forUid) return resolve();
    const list = profileWaiters.current.get(forUid) || [];
    list.push(resolve);
    profileWaiters.current.set(forUid, list);
    setTimeout(resolve, timeoutMs);
  });

  //waits for the profile as well as the sign-in, so the spinner covers the whole wait and the
  //screen closes onto the rider's own name and favourites rather than the anonymous ones
  const signIn = async ({ email: existingEmail, password }) => {
    const credential = await signInWithEmailAndPassword(auth, existingEmail, password);
    await waitForProfile(credential.user.uid);
  };

  //dropping back to anonymous. onAuthStateChanged fires with null and the effect above signs a
  //fresh anonymous user straight back in, so the app is never left without a usable profile
  const signOutRider = async () => {
    //release this device's push token before letting go of the account. signing out lands the
    //rider on a brand new anonymous account, and the device re-registers the same token against
    //it - so without this the old document keeps a copy too, and every alert gets delivered once
    //per account the device has ever held. three sign-ins, three notifications, one phone
    if (uid) {
      await updateDoc(doc(db, "users", uid), { pushToken: null }).catch(() => {});
    }
    setProfile(null);
    await firebaseSignOut(auth);
  };

  //usernames are lowercased so "Danny" and "danny" can't both be claimed
  const usernameKey = (candidate) => String(candidate).trim().toLowerCase();

  //reads the usernames index rather than querying users/. a collection query filtered by
  //userName could match any rider's document, so the rules reject it outright - which is
  //correct, since allowing it would expose every profile to any signed-in device.
  //the document id here IS the username, so this is a single-document read
  const isUsernameTaken = async (candidate) => {
    const key = usernameKey(candidate);
    if (!key) return false;
    const snapshot = await getDoc(doc(db, "usernames", key));
    return snapshot.exists();
  };

  //deletes the firestore profile, then the anonymous auth user itself.
  //removing the auth user makes onAuthStateChanged fire with null, which re-runs
  //the anonymous sign-in above and hands back a fresh uid with a blank profile
  const deleteProfile = async () => {
    if (!uid) return;
    //release the name first, otherwise it stays reserved by a profile that no longer exists
    //and nobody can ever claim it again
    if (profile?.userName) {
      await deleteDoc(doc(db, "usernames", usernameKey(profile.userName))).catch(() => {});
    }
    await deleteDoc(doc(db, "users", uid));
    setProfile(null);
    if (auth.currentUser) await deleteUser(auth.currentUser);
  };

  return {
    uid, profile, profileLoading, isAnonymous, email,
    setName, changeFavorites, isUsernameTaken, deleteProfile,
    signUp, signIn, signOutRider,
  };
};
