import { useState } from 'react'
import { SetupScreen, type GameSettings } from './ui/SetupScreen'
import { TableScreen } from './ui/TableScreen'
import { ProfileScreen } from './ui/ProfileScreen'
import { ShopScreen } from './ui/ShopScreen'
import { HandAnalysisScreen } from './ui/HandAnalysisScreen'
import { TipLayer } from './ui/TipLayer'
import { TutorialScreen } from './ui/TutorialScreen'
import { RiichiTableScreen } from './ui/riichi/RiichiTableScreen'
import { riichiRulesFrom, sanmaRulesFrom } from './ui/SetupScreen'

export function App() {
  const [settings, setSettings] = useState<GameSettings | null>(null)
  /** 主畫面之外的頁面：個人中心、商店。 */
  const [page, setPage] = useState<'home' | 'profile' | 'shop' | 'hand'>('home')
  const exit = () => setSettings(null)
  const home = () => setPage('home')

  let screen
  if (page === 'profile') screen = <ProfileScreen onBack={home} />
  else if (page === 'shop') screen = <ShopScreen onBack={home} />
  else if (page === 'hand') screen = <HandAnalysisScreen onBack={home} />
  else if (!settings) screen = <SetupScreen onStart={setSettings} onProfile={() => setPage('profile')} onShop={() => setPage('shop')} onHand={() => setPage('hand')} />
  else if (settings.difficulty === 'tutorial') screen = <TutorialScreen variant={settings.variant} onExit={exit} />
  else if (settings.variant === 'riichi') screen = <RiichiTableScreen level={settings.difficulty} rules={riichiRulesFrom(settings.riichi)} onExit={exit} />
  else if (settings.variant === 'sanma') screen = <RiichiTableScreen level={settings.difficulty} rules={sanmaRulesFrom(settings.sanma)} onExit={exit} />
  else screen = <TableScreen difficulty={settings.difficulty} stake={settings.stake} custom={settings.custom} tai={settings.tai} onExit={exit} />
  return (
    <>
      {screen}
      <TipLayer />
    </>
  )
}
