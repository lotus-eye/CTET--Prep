import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import { db } from './db/db'
import { TabBar } from './components/ui'
import { useRoute } from './lib/router'
import { visiblePackIds } from './lib/study'
import { useSettings } from './lib/settings'
import { applyUpdate, subscribeUpdate, updateReady } from './lib/pwa'
import StudyHome from './screens/StudyHome'
import SectionSetup from './screens/SectionSetup'
import SessionScreen from './screens/SessionScreen'
import MistakesScreen from './screens/MistakesScreen'
import PacksScreen from './screens/PacksScreen'
import ProgressScreen from './screens/ProgressScreen'
import SettingsScreen from './screens/SettingsScreen'

export default function App() {
  const route = useRoute()
  const settings = useSettings()
  const [first, second] = route.path
  const needRefresh = useSyncExternalStore(subscribeUpdate, updateReady)
  const mistakes = useLiveQuery(async () => {
    const ids = await visiblePackIds()
    const rows = await db.progress.where('inMistakes').equals(1).primaryKeys()
    const qs = await db.questions.bulkGet(rows as string[])
    return qs.filter((q) => q && ids.has(q.packId)).length
  }, [settings.paper])

  let screen
  let tab = 'study'
  switch (first) {
    case 'section':
      screen = <SectionSetup key={second} code={second ?? ''} />
      break
    case 'session':
      screen = <SessionScreen key={second} id={second ?? ''} />
      tab = ''
      break
    case 'mistakes':
      screen = <MistakesScreen />
      tab = 'mistakes'
      break
    case 'packs':
      screen = <PacksScreen />
      tab = 'packs'
      break
    case 'progress':
      screen = <ProgressScreen />
      tab = 'progress'
      break
    case 'settings':
      screen = <SettingsScreen />
      tab = 'settings'
      break
    default:
      screen = <StudyHome />
  }

  return (
    <div className={'app' + (tab ? ' with-tabs' : '')}>
      {needRefresh && (
        <div className="update-bar" role="status">
          <span>A new version is ready.</span>
          <button className="btn small-btn primary" onClick={applyUpdate}>
            Reload
          </button>
        </div>
      )}
      {screen}
      {tab && <TabBar active={tab} badge={mistakes} />}
    </div>
  )
}
