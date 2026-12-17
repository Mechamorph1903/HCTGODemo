// Which routes actually serve a stop.
//
// A stop is stored once per route, so the pole on Hardy St that Blue and Green both call at is
// two documents with the same name and the same coordinates. Anything that wants to say "Blue
// and Green stop here" therefore has to look across the whole collection rather than read
// stop.routeId, which only ever names the one document it happens to be holding.
//
// The map popup on Home worked this out inline; this is that logic in one place, so the popup
// and the favourites list cannot drift apart.
export const routesServingStop = (stop: any, allStops: any[], routes: any[]) => {
  if (!stop) return []

  //same name is the same pole. the admin stop editor keeps names identical across routes for
  //exactly this reason, and the transfer links below cover the cases where it does not
  const siblings = allStops.filter((s: any) => s.name === stop.name)
  const ids = new Set<string>(siblings.map((s: any) => s.routeId))

  return [...ids]
    .map((id) => routes.find((r: any) => r.id === id))
    .filter(Boolean)
    //a stable order, so the colours on a stop do not swap places between renders
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)))
}

// Routes a rider can change onto here without this stop being on them - the transfer links the
// admin drew. Kept separate because "serves this stop" and "is a short walk away" are different
// promises to make to a rider.
export const transferRoutesAt = (stop: any, allStops: any[], routes: any[]) => {
  if (!stop) return []

  const siblings = allStops.filter((s: any) => s.name === stop.name)
  const servedIds = new Set(siblings.map((s: any) => s.routeId))
  const ids = new Set<string>()

  for (const sibling of siblings) {
    for (const linkedId of sibling.transfer?.stopIds || []) {
      const other = allStops.find((s: any) => s.id === linkedId)
      if (other && !servedIds.has(other.routeId)) ids.add(other.routeId)
    }
  }

  return [...ids].map((id) => routes.find((r: any) => r.id === id)).filter(Boolean)
}
