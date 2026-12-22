// What can be at a stop, and the icon each one shows on a route's stop list. The keys are the ones
// the admin dashboard saves on a pole (poles/<id>.features, see the admin's utils/poles.js); a
// feature shows only when it is marked yes - "no" and "nobody has checked" both show nothing, since
// an icon for something missing would read as something being there.
export const POLE_FEATURES = [
  { key: 'seating', label: 'Seating', icon: { ios: 'chair.fill', android: 'event_seat' } },
  { key: 'shelter', label: 'Shelter from rain and sun', icon: { ios: 'umbrella.fill', android: 'umbrella' } },
  { key: 'lighting', label: 'Lit after dark', icon: { ios: 'lightbulb.fill', android: 'lightbulb' } },
  { key: 'accessible', label: 'Wheelchair access', icon: { ios: 'figure.roll', android: 'accessible' } },
  { key: 'crosswalk', label: 'Crosswalk nearby', icon: { ios: 'figure.walk', android: 'directions_walk' } },
  { key: 'bikeRack', label: 'Bike rack', icon: { ios: 'bicycle', android: 'pedal_bike' } },
  { key: 'trashCan', label: 'Trash can', icon: { ios: 'trash.fill', android: 'delete' } },
] as const

// the features marked yes at the pole this stop is at
export const featuresAt = (stop: any, poles: any[]) => {
  const pole = stop?.poleId ? poles.find((p: any) => p.id === stop.poleId) : null
  if (!pole?.features) return []
  return POLE_FEATURES.filter(f => pole.features[f.key] === true)
}

// the address of the photo of the pole this stop is at, or null if nobody has uploaded one. staff
// add it on the dashboard's pole page
export const photoAt = (stop: any, poles: any[]): string | null => {
  const pole = stop?.poleId ? poles.find((p: any) => p.id === stop.poleId) : null
  return typeof pole?.photo?.url === 'string' ? pole.photo.url : null
}
