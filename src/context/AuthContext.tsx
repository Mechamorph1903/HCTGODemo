import { createContext, useContext } from 'react'
import { useAuth } from '../hooks/useAuth.js'
import { usePushToken } from '../hooks/usePushToken'

//useAuth lives in a .js file, so typescript infers nothing useful from it. describing the shape
//here is what stops every consumer erroring with "property does not exist on type 'null'" -
//createContext(null) alone makes the context type literally null, so every read is a type error
type AuthValue = {
  uid: string | null
  profile: any
  //true while the signed-in account's profile is still on its way
  profileLoading: boolean
  isAnonymous: boolean
  email: string | null
  setName: (details: { firstName: string; lastName: string; userName: string }) => Promise<void>
  changeFavorites: (change: { remove: string[]; add: string[] }) => Promise<void>
  isUsernameTaken: (candidate: string) => Promise<boolean>
  deleteProfile: () => Promise<void>
  signUp: (details: {
    email: string
    password: string
    firstName?: string
    lastName?: string
    userName?: string
  }) => Promise<void>
  signIn: (details: { email: string; password: string }) => Promise<void>
  signOutRider: () => Promise<void>
}

const AuthContext = createContext<AuthValue>({} as AuthValue)

//runs the anonymous sign-in/profile logic once at the app root and hands uid/profile down to every page
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth()
  //registers for alert pushes once we know who this rider is. lives here rather than in a
  //screen so it runs once for the whole app instead of on every mount of a particular tab
  usePushToken(auth.uid)
  return <AuthContext.Provider value={auth as AuthValue}>{children}</AuthContext.Provider>
}

export function useAuthContext() {
  return useContext(AuthContext)
}
