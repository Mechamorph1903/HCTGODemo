//sends a rider's feedback to dispatch, where it shows on the dashboard's Rider Feedback page

import { collection, doc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../data/firebase.js'
import { softenCode } from './cleanText.js'

//what it is about. the ids are saved with the feedback and firestore.rules checks them, so a new
//one has to be added there and to the dashboard's Feedback page too
export const FEEDBACK_KINDS = [
  { id: 'bus', label: 'Bus or driver' },
  { id: 'stop', label: 'Bus stop' },
  { id: 'times', label: 'Times or routes' },
  { id: 'app', label: 'This app' },
  { id: 'other', label: 'Something else' },
]

//the same limit as firestore.rules, so a long message is stopped while typing, not refused after
export const MAX_FEEDBACK_LENGTH = 1000
//the most routes one report can name, also in the rules
const MAX_ROUTES = 6

//nothing here says who sent it: no name, no account id
//a transaction because it fails with no signal. a plain write would sit waiting instead, so the
//rider would see it sending forever, and lose it if they closed the app
/** @param {{ kind: string | null, message: string, routes?: string[] }} feedback */
export async function sendFeedback({ kind, message, routes = [] }) {
  const ref = doc(collection(db, 'feedback'))
  await runTransaction(db, async (transaction) => {
    transaction.set(ref, {
      kind: kind ?? 'other',
      message: softenCode(message.trim()),
      routes: routes.slice(0, MAX_ROUTES),
      handled: false,
      createdAt: serverTimestamp(),
    })
  })
}
