//the phone app moves between screens with expo-router. on the web, react-router does the moving
//and this gives the screens the same calls they use on the phone (useRouter, useLocalSearchParams,
//useFocusEffect). vite.config.js points 'expo-router' at this file.
//
//each screen is wrapped in a Screen (see App.tsx) that says whether it is the one in front and
//what its params are. tab screens stay mounted while hidden, like on the phone, so the params a
//hidden tab last had are kept rather than read from whatever page is showing now
import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export type Href = string | { pathname: string, params?: Record<string, any> }

type ScreenState = {
  focused: boolean
  params: Record<string, string>
}

const ScreenCtx = createContext<ScreenState>({ focused: true, params: {} })

export function Screen({ focused, params, children }: { focused: boolean, params: Record<string, string>, children: React.ReactNode }) {
  //a hidden screen keeps the last params it was shown with
  const last = useRef(params)
  if (focused) last.current = params
  const value = useMemo(() => ({ focused, params: last.current }), [focused, last.current])
  return <ScreenCtx.Provider value={value}>{children}</ScreenCtx.Provider>
}

//'/(tabs)/trip' is a file path on the phone; the group name is not part of the address
const cleanPath = (path: string) => path.replace(/\/\([^)]*\)/g, '') || '/'

export const hrefToPath = (href: Href) => {
  if (typeof href === 'string') return cleanPath(href)
  const params = { ...(href.params ?? {}) }
  let path = cleanPath(href.pathname).replace(/\[(\w+)\]/g, (_, key) => {
    const value = params[key]
    delete params[key]
    return encodeURIComponent(String(value ?? ''))
  })
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) query.set(key, String(value))
  }
  const qs = query.toString()
  if (qs) path += (path.includes('?') ? '&' : '?') + qs
  return path
}

export function useRouter() {
  const navigate = useNavigate()
  const location = useLocation()
  return useMemo(() => ({
    push: (href: Href) => navigate(hrefToPath(href)),
    navigate: (href: Href) => navigate(hrefToPath(href)),
    replace: (href: Href) => navigate(hrefToPath(href), { replace: true }),
    //back to the screen before, or home if this page was opened directly
    back: () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/')),
    canGoBack: () => window.history.state?.idx > 0,
    dismissTo: (href: Href) => navigate(hrefToPath(href), { replace: true }),
    dismiss: () => navigate(-1),
    setParams: (params: Record<string, any>) => {
      const query = new URLSearchParams(location.search)
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null) query.delete(key)
        else query.set(key, String(value))
      }
      const qs = query.toString()
      navigate(location.pathname + (qs ? `?${qs}` : ''), { replace: true })
    },
  }), [navigate, location.pathname, location.search])
}

export function useLocalSearchParams<T = Record<string, string>>(): T {
  return useContext(ScreenCtx).params as T
}

export const useGlobalSearchParams = useLocalSearchParams

export function useIsFocused() {
  return useContext(ScreenCtx).focused
}

//runs when the screen comes to the front and cleans up when it leaves, as on the phone
export function useFocusEffect(effect: () => void | (() => void)) {
  const { focused } = useContext(ScreenCtx)
  useEffect(() => {
    if (!focused) return
    return effect()
  }, [focused, effect])
}

export function Link({ href, children, asChild, ...rest }: any) {
  const router = useRouter()
  const onClick = (e: any) => { e.preventDefault?.(); router.push(href) }
  if (asChild && children) {
    const child = Array.isArray(children) ? children[0] : children
    return { ...child, props: { ...child.props, onPress: onClick } }
  }
  return <a href={hrefToPath(href)} onClick={onClick} {...rest}>{children}</a>
}
