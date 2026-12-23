//takes code out of what a rider types, used by every text box in the app but the password. the same
//characters as the dashboard's cleanInputs.js, and firestore.rules refuses them too, since anyone can
//skip the app and write to the database directly
//
//what html, scripts and templates are written with and plain writing is not. apostrophes, dollar
//signs and brackets stay, or "the driver's side" could not be typed
const CODE_CHARACTERS = /[<>{}`\\]/g

export const cleanText = (text) => text.replace(CODE_CHARACTERS, '')

//a username is also the name of its document, where a slash would mean a folder
export const cleanUsername = (text) => cleanText(text).replace(/[/\s]/g, '')

//the most each box takes. firestore.rules allows a little more, so the box always stops first
export const MAX_NAME_LENGTH = 50
export const MAX_USERNAME_LENGTH = 30
export const MAX_EMAIL_LENGTH = 254
export const MAX_SEARCH_LENGTH = 200
