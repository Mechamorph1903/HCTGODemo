import { useEffect, useState } from 'react'
import { useTransitData } from '@/context/TransitDataContext'
import { loadCachedContact, contactNeedsFetch, fetchContact } from '@/utils/contactStore'

export type Contact = {
  phone: string
  email: string
  address: string
  links: { label: string, url: string }[]
  socials: { platform: string, url: string }[]
}

//HCT's contact details for a page to show: the copy on the phone at once, then a fresh one only if
//the dashboard has changed them since (see utils/contactStore). null until the saved copy is read
export function useContact() {
  const { contactVersion } = useTransitData()
  const [contact, setContact] = useState<Contact | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const saved = await loadCachedContact()
      if (cancelled) return
      if (saved) setContact(saved.contact)
      if (!contactNeedsFetch(saved, contactVersion)) return
      try {
        const fresh = await fetchContact()
        if (!cancelled) setContact(fresh.contact)
      } catch (error) {
        console.log('could not load contact details:', error)
      }
    }
    load()
    return () => { cancelled = true }
  }, [contactVersion])

  return contact
}
