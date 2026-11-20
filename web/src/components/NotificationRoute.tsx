import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'

export default function NotificationRoute() {
  const navigate = useNavigate()
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let disposed = false
    const listener = LocalNotifications.addListener('localNotificationActionPerformed', () => {
      if (!disposed) navigate('/check-in')
    })
    return () => { disposed = true; void listener.then(handle => handle.remove()) }
  }, [navigate])
  return null
}
