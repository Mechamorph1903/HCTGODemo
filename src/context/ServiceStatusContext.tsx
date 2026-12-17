import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import { doc, onSnapshot } from 'firebase/firestore'
import { db } from '@/data/firebase'

//whether dispatch has halted the whole service, from the halt control on the admin dashboard.
//one document that almost never changes, so listening costs a read each time the app comes to the
//front and one more if a halt is called. no document at all means nobody has ever halted anything
type ServiceStatus = { halted: boolean, message: string }

const RUNNING: ServiceStatus = { halted: false, message: '' }

const ServiceStatusContext = createContext<ServiceStatus>(RUNNING)

export function ServiceStatusProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<ServiceStatus>(RUNNING)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'))
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (!appActive) return
    return onSnapshot(
      doc(db, 'system', 'status'),
      (snap) => {
        const data = snap.data()
        //only an explicit false is a halt, so a missing or half written document never stops the app
        setStatus({ halted: data?.serviceActive === false, message: data?.emergencyMessage ?? '' })
      },
      //keeps whatever was last known. a dropped connection says nothing about the buses
      (err) => console.log('service status:', err)
    )
  }, [appActive])

  const value = useMemo(() => status, [status])
  return <ServiceStatusContext.Provider value={value}>{children}</ServiceStatusContext.Provider>
}

export const useServiceStatus = () => useContext(ServiceStatusContext)
