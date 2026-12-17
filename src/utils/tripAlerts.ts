//the web version of the phone's trip alerts: telling a rider what is happening without them
//having to look at the screen. a screen reader hears the announcement through a live region, and
//if the rider allowed notifications the browser shows one. same exports as the phone file

export const TRIP_ALERT_KIND = 'trip'

//one tag for every trip alert, so "your stop is next" is replaced by "get off here" rather than stacking
const ALERT_TAG = 'trip-get-off'

//asked when the rider starts a trip, the moment the reason for asking is obvious. saying no is a
//real answer: the trip still works, and a screen reader still hears every alert
export const prepareTripAlerts = async () => {
  try {
    if ('Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission()
    }
  } catch (err) {
    console.log('trip alerts: setup failed', err)
  }
}

//a visually hidden live region that screen readers read out when its text changes
let region: HTMLElement | null = null
export const announce = (message: string) => {
  if (!region) {
    region = document.createElement('div')
    region.setAttribute('aria-live', 'assertive')
    region.setAttribute('role', 'status')
    region.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap'
    document.body.appendChild(region)
  }
  //cleared first so the same message twice is still read twice
  region.textContent = ''
  setTimeout(() => { if (region) region.textContent = message }, 50)
}

let current: Notification | null = null
export const notifyRider = async (title: string, body: string) => {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    current = new Notification(title, { body, tag: ALERT_TAG })
  } catch (err) {
    console.log('trip alerts: could not notify', err)
  }
}

//once the rider is off the bus, "get off here" is wrong
export const clearTripAlert = async () => {
  current?.close()
  current = null
}
