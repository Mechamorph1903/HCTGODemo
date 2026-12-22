//stop names drawn under the stops on a map: the route page, the home map once zoomed in, and the
//trip map. one style, so the three read the same.
//
//names that would overlap another are left out by the map (textAllowOverlap false) and come back as
//you zoom in, so a crowded downtown never turns into a pile of words.

//the home map names its stops only from here in, a few streets across. further out its two hundred
//stops' names covered the lines; 15 waited longer than it needed to, names already fit at 14
export const HOME_LABEL_MIN_ZOOM = 14

//typed loosely: the map library's types refuse a data-driven offset written as a constant, though
//the map itself takes it
export const stopLabelStyle = (isDark: boolean): Record<string, any> => ({
  textField: ['get', 'name'],
  textSize: 11,
  textAnchor: 'top',
  //in ems of the text. a transfer stop's icon is bigger than a dot, so its name sits lower
  textOffset: ['case', ['==', ['get', 'isTransfer'], true], ['literal', [0, 1.3]], ['literal', [0, 0.8]]],
  //long names wrap onto a second line rather than running across the neighbours
  textMaxWidth: 9,
  //light text with a dark halo on the dark map, dark text with a white halo on the light one
  textColor: isDark ? '#F3F4F6' : '#111111',
  textHaloColor: isDark ? '#000000' : '#ffffff',
  textHaloWidth: 1.5,
  textAllowOverlap: false,
  //a stop skipped today fades, the same as its dot
  textOpacity: ['case', ['==', ['get', 'isSkipped'], true], 0.5, 1],
})
