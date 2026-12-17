//on the phone this registers for dispatch alert pushes. the web build has no push registration,
//so riders see alerts in the app instead. kept so AuthContext, copied from the phone app, is unchanged
export function usePushToken(_uid: string | null) {}
