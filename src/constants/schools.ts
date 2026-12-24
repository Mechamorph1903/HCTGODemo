//the colleges and schools whose places wear their colours in Explore, so a student can spot their
//own school's without reading to the end of a long name.
//
//staff keep the real list on the dashboard, under Schools on the Places page (see useSchools). this
//one is what shows before that has loaded, or if it never has. the dashboard starts from the same
//list, in its utils/schools.js

export type School = {
  //the letters on the end of its places' names, like (USM)
  key: string
  name: string
  //other names that mean this school
  aliases: string[]
  //the circle and the words, then the icon in the circle
  primary: string
  secondary: string
  //a path in Storage, shown on all its places instead of the circle and icon
  logo?: string | null
}

export const DEFAULT_SCHOOLS: School[] = [
  { key: 'USM', name: 'University of Southern Mississippi', aliases: ['USM', 'Southern Miss'], primary: '#FFC72C', secondary: '#000000' },
  { key: 'PRCC', name: 'Pearl River Community College', aliases: ['PRCC'], primary: '#76212D', secondary: '#FDBB2D' },
  { key: 'WCU', name: 'William Carey University', aliases: ['WCU', 'William Carey'], primary: '#B10023', secondary: '#FFFFFF' },
  { key: 'HHS', name: 'Hattiesburg High School', aliases: [], primary: '#5B2C9F', secondary: '#FFC72C' },
  {
    key: 'HPSD', name: 'Hattiesburg Public School District',
    aliases: ['Hawkins Elementary', 'Thames Elementary', 'Woodley Elementary', 'Rowan Elementary', 'Grace Christian Elementary', 'Burger Middle', 'Lillie Burney', 'Mary Bethune'],
    primary: '#5B2C9F', secondary: '#FFC72C',
  },
  { key: 'SHCS', name: 'Sacred Heart Catholic School', aliases: ['Sacred Heart School', 'Sacred Heart Catholic High School'], primary: '#034CB2', secondary: '#FFFFFF' },
  { key: 'PCS', name: 'Presbyterian Christian School', aliases: ['Presbyterian Christian'], primary: '#034CB2', secondary: '#FFFFFF' },
]
