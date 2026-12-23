//the phone app draws its maps with @rnmapbox/maps, which is native only. this is the slice of it the
//screens actually use (MapView, Camera, ShapeSource, Line/Circle/SymbolLayer, MarkerView,
//UserLocation, Images) rebuilt on mapbox-gl, so the screens copied from the phone app run here unchanged.
//vite.config.js points '@rnmapbox/maps' at this file
import { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { View } from 'react-native'
import mapboxgl from 'mapbox-gl'

type Coord = [number, number]

type PressTarget = {
  sourceId: string
  layerIds: Set<string>
  onPress?: (e: any) => void
  hitbox?: { width: number, height: number }
}

type MapState = {
  map: mapboxgl.Map | null
  //bumped every time a style finishes loading. a style swap (light to dark) throws away every
  //source and layer, so everything keyed on this adds itself again
  styleVersion: number
  pressTargets: Map<string, PressTarget>
}

const MapCtx = createContext<MapState>({ map: null, styleVersion: 0, pressTargets: new Map() })
const SourceCtx = createContext<string | null>(null)

const HATTIESBURG: Coord = [-89.2903, 31.3271]

//rnmapbox takes padding as one number, [vertical, horizontal] or [top, right, bottom, left]
const toPadding = (padding: any) => {
  if (padding == null) return 0
  if (typeof padding === 'number') return padding
  if (Array.isArray(padding)) {
    if (padding.length === 2) return { top: padding[0], bottom: padding[0], left: padding[1], right: padding[1] }
    if (padding.length === 4) return { top: padding[0], right: padding[1], bottom: padding[2], left: padding[3] }
  }
  return {
    top: padding.paddingTop ?? 0,
    right: padding.paddingRight ?? 0,
    bottom: padding.paddingBottom ?? 0,
    left: padding.paddingLeft ?? 0,
  }
}

const MapView = forwardRef(function MapView({ style, styleURL, onPress, onMapIdle, children }: any, ref) {
  const container = useRef<HTMLDivElement | null>(null)
  const [map, setMap] = useState<mapboxgl.Map | null>(null)
  const [styleVersion, setStyleVersion] = useState(0)
  const pressTargets = useRef(new Map<string, PressTarget>()).current
  //latest callbacks, so the map's own listeners never need re-binding
  const onPressRef = useRef(onPress)
  const onIdleRef = useRef(onMapIdle)
  onPressRef.current = onPress
  onIdleRef.current = onMapIdle

  useEffect(() => {
    if (!container.current) return
    const m = new mapboxgl.Map({
      container: container.current,
      style: styleURL ?? 'mapbox://styles/mapbox/streets-v12',
      center: HATTIESBURG,
      zoom: 12,
      attributionControl: false,
    })
    //the phone app moves the logo and attribution to the bottom left, clear of its map buttons
    m.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left')
    m.on('style.load', () => setStyleVersion((v) => v + 1))

    m.on('click', (e) => {
      //a tap on a pressable source wins over a tap on the map, the way it does on the phone
      for (const target of [...pressTargets.values()].reverse()) {
        const layers = [...target.layerIds].filter((id) => m.getLayer(id))
        if (!layers.length || !target.onPress) continue
        const w = (target.hitbox?.width ?? 44) / 2
        const h = (target.hitbox?.height ?? 44) / 2
        const features = m.queryRenderedFeatures(
          [[e.point.x - w, e.point.y - h], [e.point.x + w, e.point.y + h]],
          { layers },
        )
        if (features.length) {
          target.onPress({
            features,
            coordinates: { latitude: e.lngLat.lat, longitude: e.lngLat.lng },
            point: { x: e.point.x, y: e.point.y },
          })
          return
        }
      }
      onPressRef.current?.({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [e.lngLat.lng, e.lngLat.lat] },
        properties: { screenPointX: e.point.x, screenPointY: e.point.y },
      })
    })

    m.on('moveend', () => {
      const c = m.getCenter()
      const b = m.getBounds()
      onIdleRef.current?.({
        properties: {
          center: [c.lng, c.lat],
          zoom: m.getZoom(),
          bounds: b ? { ne: [b.getEast(), b.getNorth()], sw: [b.getWest(), b.getSouth()] } : null,
        },
      })
    })

    //tab screens stay mounted while hidden, and a map that was hidden comes back the wrong size
    const resize = new ResizeObserver(() => m.resize())
    resize.observe(container.current)

    setMap(m)
    return () => {
      resize.disconnect()
      m.remove()
      setMap(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  //the zoom buttons ask how far in the map is. a promise, as it is on the phone
  useImperativeHandle(ref, () => ({ getZoom: async () => map?.getZoom() }), [map])

  //the light/dark switch
  const appliedStyle = useRef(styleURL)
  useEffect(() => {
    if (!map || !styleURL || appliedStyle.current === styleURL) return
    appliedStyle.current = styleURL
    map.setStyle(styleURL)
  }, [map, styleURL])

  return (
    <View style={style}>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      <MapCtx.Provider value={{ map, styleVersion, pressTargets }}>
        {children}
      </MapCtx.Provider>
    </View>
  )
})

//the camera calls the screens make. calls that arrive before the map exists are held and played
//once it does, the way the native camera queues them
const Camera = forwardRef(function Camera({ defaultSettings }: any, ref) {
  const { map } = useContext(MapCtx)
  const pending = useRef<((m: mapboxgl.Map) => void) | null>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  mapRef.current = map

  const run = (op: (m: mapboxgl.Map) => void) => {
    if (mapRef.current) op(mapRef.current)
    else pending.current = op
  }

  const fit = (m: mapboxgl.Map, ne: Coord, sw: Coord, padding: any, duration: number) => {
    m.fitBounds([sw, ne], { padding: toPadding(padding), duration })
  }

  useImperativeHandle(ref, () => ({
    fitBounds: (ne: Coord, sw: Coord, padding: any = 0, duration = 0) =>
      run((m) => fit(m, ne, sw, padding, duration)),
    setCamera: (cfg: any = {}) => run((m) => {
      if (cfg.bounds) return fit(m, cfg.bounds.ne, cfg.bounds.sw, cfg.bounds, cfg.animationDuration ?? 0)
      m.easeTo({
        ...(cfg.centerCoordinate && { center: cfg.centerCoordinate }),
        ...(cfg.zoomLevel != null && { zoom: cfg.zoomLevel }),
        ...(cfg.heading != null && { bearing: cfg.heading }),
        ...(cfg.pitch != null && { pitch: cfg.pitch }),
        ...(cfg.padding && { padding: toPadding(cfg.padding) }),
        duration: cfg.animationDuration ?? 0,
      })
    }),
    flyTo: (center: Coord, duration = 2000) => run((m) => m.flyTo({ center, duration })),
    zoomTo: (zoom: number, duration = 2000) => run((m) => m.easeTo({ zoom, duration })),
    moveTo: (center: Coord, duration = 0) => run((m) => m.easeTo({ center, duration })),
  }))

  //defaultSettings is where the map opens, applied once
  const applied = useRef(false)
  useEffect(() => {
    if (!map) return
    if (!applied.current && defaultSettings) {
      applied.current = true
      if (defaultSettings.bounds) {
        fit(map, defaultSettings.bounds.ne, defaultSettings.bounds.sw, defaultSettings.bounds, 0)
      } else {
        map.jumpTo({
          center: defaultSettings.centerCoordinate ?? HATTIESBURG,
          zoom: defaultSettings.zoomLevel ?? 12,
        })
      }
    }
    if (pending.current) {
      const op = pending.current
      pending.current = null
      op(map)
    }
  }, [map, defaultSettings])

  return null
})

function ShapeSource({ id, shape, onPress, hitbox, children }: any) {
  const { map, styleVersion, pressTargets } = useContext(MapCtx)
  //children only render once the source exists, because a layer added before its source throws
  const [readyFor, setReadyFor] = useState(-1)

  useLayoutEffect(() => {
    if (!map || !styleVersion) return
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: shape })
    setReadyFor(styleVersion)
    return () => {
      if (!map.getStyle()) return
      //layers first: a source still in use cannot be removed
      for (const layer of map.getStyle().layers ?? []) {
        if ((layer as any).source === id) map.removeLayer(layer.id)
      }
      if (map.getSource(id)) map.removeSource(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, styleVersion, id])

  useEffect(() => {
    const source = map?.getSource(id) as mapboxgl.GeoJSONSource | undefined
    source?.setData(shape)
  }, [map, id, shape])

  useEffect(() => {
    const target = pressTargets.get(id) ?? { sourceId: id, layerIds: new Set<string>() }
    target.onPress = onPress
    target.hitbox = hitbox
    pressTargets.set(id, target)
  }, [pressTargets, id, onPress, hitbox])
  useEffect(() => () => { pressTargets.delete(id) }, [pressTargets, id])

  if (readyFor !== styleVersion || !styleVersion) return null
  return <SourceCtx.Provider value={id}>{children}</SourceCtx.Provider>
}

//rnmapbox puts every style key in one object. mapbox-gl splits them into layout and paint
const LAYOUT_KEYS = new Set([
  'visibility', 'lineCap', 'lineJoin', 'lineMiterLimit', 'lineRoundLimit', 'lineSortKey',
  'circleSortKey', 'symbolPlacement', 'symbolSpacing', 'symbolAvoidEdges', 'symbolSortKey', 'symbolZOrder',
])
const isLayoutKey = (key: string) => {
  if (LAYOUT_KEYS.has(key)) return true
  if (key.startsWith('text') || key.startsWith('icon')) {
    return !/(Color|HaloColor|HaloWidth|HaloBlur|Opacity|Translate|TranslateAnchor|EmissiveStrength)$/.test(key)
  }
  return false
}
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

const splitStyle = (style: Record<string, any> = {}) => {
  const layout: Record<string, any> = {}
  const paint: Record<string, any> = {}
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined || key.endsWith('Transition')) continue
    ;(isLayoutKey(key) ? layout : paint)[kebab(key)] = value
  }
  return { layout, paint }
}

function makeLayer(type: 'line' | 'circle' | 'symbol') {
  return function Layer({ id, style, filter, minZoomLevel, maxZoomLevel, belowLayerID }: any) {
    const { map, styleVersion, pressTargets } = useContext(MapCtx)
    const sourceId = useContext(SourceCtx)

    useLayoutEffect(() => {
      if (!map || !sourceId || !styleVersion) return
      const { layout, paint } = splitStyle(style)
      if (!map.getLayer(id)) {
        map.addLayer({
          id, type, source: sourceId, layout, paint,
          ...(filter && { filter }),
          ...(minZoomLevel != null && { minzoom: minZoomLevel }),
          ...(maxZoomLevel != null && { maxzoom: maxZoomLevel }),
        } as any, belowLayerID && map.getLayer(belowLayerID) ? belowLayerID : undefined)
      }
      pressTargets.get(sourceId)?.layerIds.add(id)
      return () => {
        pressTargets.get(sourceId)?.layerIds.delete(id)
        if (map.getStyle() && map.getLayer(id)) map.removeLayer(id)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map, sourceId, styleVersion, id])

    //style changes after the layer exists, such as a route being dimmed
    useEffect(() => {
      if (!map || !map.getLayer(id)) return
      const { layout, paint } = splitStyle(style)
      for (const [k, v] of Object.entries(layout)) map.setLayoutProperty(id, k, v)
      for (const [k, v] of Object.entries(paint)) map.setPaintProperty(id, k, v)
      if (filter) map.setFilter(id, filter)
    }, [map, id, style, filter])

    return null
  }
}

const LineLayer = makeLayer('line')
const CircleLayer = makeLayer('circle')
const SymbolLayer = makeLayer('symbol')

//named icon images for symbol layers to use by name (iconImage), as rnmapbox's <Images> registers
//them. here each one is a file address, which is what vite gives for an imported png. a style swap
//(light to dark) throws images away with everything else, so they are added again on styleVersion
function Images({ images }: any) {
  const { map, styleVersion } = useContext(MapCtx)

  useEffect(() => {
    if (!map || !styleVersion || !images) return
    let cancelled = false
    for (const [name, entry] of Object.entries(images)) {
      const url = typeof entry === 'string' ? entry : (entry as any)?.uri ?? (entry as any)?.url
      if (!url || map.hasImage(name)) continue
      map.loadImage(url, (err, image) => {
        if (cancelled || err || !image || map.hasImage(name)) return
        map.addImage(name, image)
      })
    }
    return () => { cancelled = true }
  }, [map, styleVersion, images])

  return null
}

//rnmapbox anchors with fractions of the view; mapbox-gl with named positions
const toAnchor = (anchor?: { x: number, y: number }): mapboxgl.Anchor => {
  if (!anchor) return 'center'
  const v = anchor.y <= 0.25 ? 'top' : anchor.y >= 0.75 ? 'bottom' : ''
  const h = anchor.x <= 0.25 ? 'left' : anchor.x >= 0.75 ? 'right' : ''
  return ((v && h) ? `${v}-${h}` : v || h || 'center') as mapboxgl.Anchor
}

function MarkerView({ coordinate, anchor, children }: any) {
  const { map } = useContext(MapCtx)
  const [element] = useState(() => document.createElement('div'))
  const marker = useRef<mapboxgl.Marker | null>(null)

  useEffect(() => {
    if (!map) return
    marker.current = new mapboxgl.Marker({ element, anchor: toAnchor(anchor) }).setLngLat(coordinate).addTo(map)
    return () => { marker.current?.remove(); marker.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, element])

  useEffect(() => { marker.current?.setLngLat(coordinate) }, [coordinate])

  return createPortal(children, element)
}

//the blue dot. the browser asks for location permission the first time this mounts
function UserLocation({ onUpdate, visible = true }: any) {
  const { map } = useContext(MapCtx)
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate

  useEffect(() => {
    if (!map || !navigator.geolocation) return
    const dot = document.createElement('div')
    dot.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#3B82F6;border:3px solid #fff;box-shadow:0 0 0 4px rgba(59,130,246,0.25)'
    const marker = new mapboxgl.Marker({ element: dot })
    let added = false

    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        const lngLat: Coord = [pos.coords.longitude, pos.coords.latitude]
        marker.setLngLat(lngLat)
        if (visible && !added) { marker.addTo(map); added = true }
        onUpdateRef.current?.({ coords: pos.coords, timestamp: pos.timestamp })
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 10000 },
    )
    return () => {
      navigator.geolocation.clearWatch(watch)
      marker.remove()
    }
  }, [map, visible])

  return null
}

const setAccessToken = (token: string) => {
  mapboxgl.accessToken = token
}

const StyleURL = {
  Street: 'mapbox://styles/mapbox/streets-v12',
  Dark: 'mapbox://styles/mapbox/dark-v11',
  Light: 'mapbox://styles/mapbox/light-v11',
  Outdoors: 'mapbox://styles/mapbox/outdoors-v12',
  Satellite: 'mapbox://styles/mapbox/satellite-v9',
  SatelliteStreet: 'mapbox://styles/mapbox/satellite-streets-v12',
}

const MapboxGL = {
  MapView, Camera, ShapeSource, LineLayer, CircleLayer, SymbolLayer, MarkerView, UserLocation, Images,
  setAccessToken, StyleURL,
}

export { MapView, Camera, ShapeSource, LineLayer, CircleLayer, SymbolLayer, MarkerView, UserLocation, Images, setAccessToken, StyleURL }
export default MapboxGL
