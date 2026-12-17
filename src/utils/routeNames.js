//a route's name the way riders see it. a regular route carries the noun - "Blue Route" or "Blue
//Line", whichever the screen uses. a special route is a one-off service with a name of its own,
//"Game Day Shuttle", and "Game Day Shuttle Line" reads wrong, so it is shown exactly as named.
//every screen that puts a word after a route's name goes through here, so one screen can never
//say "Game Day Shuttle Route" while the next says "Game Day Shuttle"
export const routeLabel = (route, noun = 'Route') => {
	if (!route) return ''
	return route.isSpecial ? route.name : `${route.name} ${noun}`
}
