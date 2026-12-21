import transferStopIcon from '@/assets/images/transfer-stop.png'

//how a transfer stop is drawn on the maps: a white disc with a dark ring and swap arrows, in place of
//the small route-coloured dot every other stop gets. a transfer here is one set up on the dashboard
//(a stop's transfer.stopIds), never guessed from stops that happen to sit close together.
//
//the disc is neutral rather than in a route's colour because a transfer stop belongs to more than
//one route, and it reads on both the light and the dark map.

//the image, registered on a map by <MapboxGL.Images images={TRANSFER_STOP_IMAGES} />. the png is drawn
//at three times its largest size, so it stays sharp on high density screens; iconSize brings it down
export const TRANSFER_STOP_IMAGES = { 'transfer-stop': transferStopIcon }

//the stop source's features carry isTransfer. the dot layer takes the rest, the icon layer these
export const isTransfer = ['==', ['get', 'isTransfer'], true] as const
export const notTransfer = ['!=', ['get', 'isTransfer'], true] as const

//typed loosely: the map library's types refuse a zoom expression written as a constant, though the
//map itself takes it
export const transferStopStyle: Record<string, any> = {
  iconImage: 'transfer-stop',
  //small with the whole city in view, where a full size disc at every transfer covered the lines,
  //growing to 26 points by street level
  iconSize: ['interpolate', ['linear'], ['zoom'], 11, 0.16, 14, 1 / 3],
  //always drawn, even where it overlaps a label or another stop. a transfer is worth seeing
  iconAllowOverlap: true,
  iconIgnorePlacement: true,
  //a stop skipped today fades, the same as the dots do
  iconOpacity: ['case', ['get', 'isSkipped'], 0.5, 1],
}
