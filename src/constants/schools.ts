//Hattiesburg's three colleges and their colours, so a student can spot their own school's places in
//Explore without reading to the end of a long name.
//
//a place belongs to a school when its name says so. staff end the name with (USM), (PRCC) or (WCU)
//on the dashboard's Places page, and the schools' full names count too. only the name is checked, not
//the address: plenty of places on William Carey Parkway have nothing to do with the university

type School = {
  name: RegExp
  //the icon and the circle behind it, in the school's two colours
  circle: string
  icon: string
  //the words under the place's name. the true colour where it can be read, a darker or lighter shade
  //where it cannot: gold on white and maroon on black both all but disappear
  textLight: string
  textDark: string
}

const SCHOOLS: School[] = [
  //USM: black and gold
  { name: /\bUSM\b|\bSouthern Miss\b|University of Southern Mississippi/i, circle: '#FFC72C', icon: '#000000', textLight: '#8A6100', textDark: '#FFC72C' },
  //PRCC: maroon and gold
  { name: /\bPRCC\b|Pearl River Community College/i, circle: '#76212D', icon: '#FDBB2D', textLight: '#76212D', textDark: '#D58C98' },
  //William Carey: red, black and white
  { name: /\bWCU\b|\bWilliam Carey\b|\(Carey\)/i, circle: '#B10023', icon: '#FFFFFF', textLight: '#B10023', textDark: '#FF5A6E' },
]

export const schoolOf = (placeName: string) => SCHOOLS.find((s) => s.name.test(placeName)) ?? null
