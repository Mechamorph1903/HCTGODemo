//the stops a route's buses are passing by for now, and what riders are told about it. staff pick the
//stops and give the reason on the route's page in the admin dashboard, which shows the same words
//before they save (its own copy of detourWords is in src/utils/detour.js there)

//in the order the bus would have reached them. an id left behind by a deleted stop is ignored, so
//the count always matches the list
export const skippedStopsOf = (route, stops) => {
  const skipped = new Set(route?.skippedStops || [])
  if (!skipped.size) return []
  return (stops || [])
    .filter(stop => stop.routeId === route.id && skipped.has(stop.id))
    .sort((a, b) => a.stopNum - b.stopNum)
}

//the strip stays put above the page, so a long list would leave no room to read the rest of it
const MOST_LISTED = 5

//one stop to a line, since the names have "and" and commas in them already
export const detourWords = (names, reason) => {
  const listed = names.length > MOST_LISTED + 1 ? names.slice(0, MOST_LISTED) : names
  const lines = listed.map(name => `• ${name}`)
  if (listed.length < names.length) lines.push(`and ${names.length - listed.length} more, marked in the list below`)
  const why = (reason || '').trim().replace(/[.\s]+$/, '')
  const lead = names.length === 1 ? 'This stop is being skipped' : 'The following stops are being skipped'
  return `${lead}${why ? ` due to ${why}` : ' for now'}:\n${lines.join('\n')}`
}
