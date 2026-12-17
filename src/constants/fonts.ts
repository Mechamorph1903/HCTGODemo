//the one place the app's font is chosen. to change the font, install the new package and edit
//this file - _layout.tsx and every style read from here, so nothing else needs touching.
//
//1. import the font's weights from its @expo-google-fonts package
//2. list them in fontAssets (what gets loaded at startup, see _layout.tsx)
//3. point the names in `fonts` at them (what styles use as fontFamily)
import { CabinSketch_400Regular, CabinSketch_700Bold } from '@expo-google-fonts/cabin-sketch'
import { Condiment_400Regular } from '@expo-google-fonts/condiment'
import { RacingSansOne_400Regular } from '@expo-google-fonts/racing-sans-one'
import {Bungee_400Regular} from '@expo-google-fonts/bungee'


//handed to useFonts in _layout.tsx. the keys become the fontFamily names
export const fontAssets = {
  CabinSketch_400Regular,
  CabinSketch_700Bold,
  Condiment_400Regular,
  RacingSansOne_400Regular,
  Bungee_400Regular


}

//what styles use: fontFamily: fonts.heading
//a custom font's weight is part of its name, so don't also set fontWeight on a style using these
export const fonts = {
  heading: 'Condiment_400Regular',
  headingLight: 'CabinSketch_400Regular',
  heading2: 'CabinSketch_700Bold',
  headingLight2: 'CabinSketch_400Regular',
  heading3: 'RacingSansOne_400Regular',
  heading4: 'Bungee_400Regular',
}