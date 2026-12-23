//the phone's native date and time picker, as the browser's own date-time field. onChange is
//called the way the native picker calls it, (event, date) with event.type 'set', so the trip
//screen needs no changes. vite.config.js points '@react-native-community/datetimepicker' here
import { useTheme } from '@/hooks/use-theme'

const pad = (n: number) => String(n).padStart(2, '0')
const toInput = (d: Date, mode: string) => {
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return mode === 'date' ? date : mode === 'time' ? time : `${date}T${time}`
}

//Android's pickers, which the trip screen only opens on Android. here so the import has something
export const DateTimePickerAndroid = { open: (_params: any) => {}, dismiss: async (_mode?: any) => false }

export default function DateTimePicker({ value, mode = 'date', minimumDate, onChange, accentColor }: any) {
  const theme = useTheme()
  const type = mode === 'date' ? 'date' : mode === 'time' ? 'time' : 'datetime-local'
  return (
    <input
      type={type}
      value={toInput(value ?? new Date(), mode)}
      min={minimumDate && mode !== 'time' ? toInput(minimumDate, mode) : undefined}
      onChange={(e) => {
        const raw = e.target.value
        if (!raw) return
        let next: Date
        if (mode === 'time') {
          const [h, m] = raw.split(':').map(Number)
          next = new Date(value ?? new Date())
          next.setHours(h, m, 0, 0)
        } else {
          next = new Date(raw)
        }
        onChange?.({ type: 'set', nativeEvent: { timestamp: next.getTime() } }, next)
      }}
      style={{
        alignSelf: 'flex-start', marginTop: 8, padding: '8px 10px', borderRadius: 10,
        border: `1px solid ${theme.border}`, background: theme.backgroundElement, color: theme.text,
        accentColor, fontSize: 15, colorScheme: 'light dark',
      }}
    />
  )
}
