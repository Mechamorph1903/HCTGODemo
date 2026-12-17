import { useCallback, useRef, useState } from 'react'
import { findSuggestions, normalise } from '@/utils/placeSearch'

// One search box's suggestions, shared by the trip planner and the search sheet.
//
// the directory and stops are searched by default, and mapbox only once the rider taps "Not listed?
// Search all addresses" - see utils/placeSearch. that tap is remembered until the box is cleared or
// left, so someone typing an address carries on getting addresses without tapping again on every
// letter.
//
// every search carries a number, and an answer to anything but the latest is dropped. a search still
// in flight used to land after a place had been picked and bring the list back over the filled box,
// as if the tap had not taken.
export function usePlaceSearch(getContext: () => any) {
  const [suggestions, setSuggestions] = useState<any[]>([])
  //whether mapbox was part of the list on screen. when it was not, the list offers to ask it
  const [searchedAddresses, setSearchedAddresses] = useState(false)
  //an answer has come back for what is typed, so an empty list really means nothing matched
  const [searched, setSearched] = useState(false)
  const seq = useRef(0)
  const addressMode = useRef(false)

  //anything in flight is forgotten. on a pick, on focus, and before every new search
  const cancel = useCallback(() => { seq.current += 1 }, [])

  //back to an untouched box: no list, and the next search starts with the directory again
  const reset = useCallback(() => {
    seq.current += 1
    addressMode.current = false
    setSuggestions([])
    setSearched(false)
    setSearchedAddresses(false)
  }, [])

  const search = (text: string) => {
    seq.current += 1
    const n = seq.current
    if (normalise(text).length < 2) {
      setSuggestions([])
      setSearched(false)
      return
    }
    findSuggestions(text, getContext(), { includeAddresses: addressMode.current }).then(({ results, searchedAddresses: asked }) => {
      if (n !== seq.current) return
      setSuggestions(results)
      setSearchedAddresses(asked)
      setSearched(true)
    })
  }

  //the "Not listed? Search all addresses" row
  const searchAll = (text: string) => {
    addressMode.current = true
    search(text)
  }

  return { suggestions, searchedAddresses, searched, search, searchAll, cancel, reset }
}
