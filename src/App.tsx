import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import { TabBar } from './components/ui'
import { applyUpdate, subscribeUpdate, updateReady } from './lib/pwa'
import { useRoute } from './lib/router'
import { mistakeItems } from './lib/study'
import DataScreen from './screens/DataScreen'
import HomeScreen from './screens/HomeScreen'
import MistakesScreen from './screens/MistakesScreen'
import PackDetail from './screens/PackDetail'
import SessionScreen from './screens/SessionScreen'
import SettingsScreen from './screens/SettingsScreen'

export default function App() {
  const [first, second = ''] = useRoute().path
  const needRefresh = useSyncExternalStore(subscribeUpdate, updateReady)
  const mistakes = useLiveQuery(async () => (await mistakeItems()).length, [])

  let screen
  let tab = 'papers'
  switch (first) {
    case 'session':
      screen = <SessionScreen key={second} id={second} />
      tab = ''
      break
    case 'pack':
      screen = <PackDetail key={second} packId={second} />
      break
    case 'mistakes':
      screen = <MistakesScreen />
      tab = 'mistakes'
      break
    case 'data':
      screen = <DataScreen />
      tab = 'settings'
      break
    case 'settings':
      screen = <SettingsScreen />
      tab = 'settings'
      break
    default:
      screen = <HomeScreen />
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
      {tab && <TabBar active={tab} mistakes={mistakes} />}
    </div>
  )
}
