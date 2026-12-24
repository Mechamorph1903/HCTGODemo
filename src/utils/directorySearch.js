import { normalise } from './placeSearch'

//the search box on Explore's Local Directory. looser than the trip planner's search (scoreMatch in
//placeSearch), which has six rows to spend and so wants the name first. this one only narrows a list
//the rider is already looking at, so a street name on its own finds everything on that street

//every place's words worked out once, when the directory loads, rather than on every key press
export const indexDirectory = (places) => places.map((place) => ({
  place,
  words: `${normalise(place.name)} ${normalise(place.address)}`.split(' '),
  //the name with no spaces, so "chickfila" finds Chick-fil-A
  joined: normalise(place.name).replace(/ /g, ''),
}))

//every word typed has to begin a word in the name or the address, in any order
export const searchDirectory = (index, query) => {
  const typed = normalise(query)
  if (!typed) return index.map((entry) => entry.place)
  const tokens = typed.split(' ')
  const joined = tokens.join('')
  return index
    .filter((entry) => entry.joined.startsWith(joined) || tokens.every((t) => entry.words.some((w) => w.startsWith(t))))
    .map((entry) => entry.place)
}
