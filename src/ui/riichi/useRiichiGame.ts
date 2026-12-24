import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRng, randomSeed } from '../../engine'
import {
  applyRiichiIfLegal,
  getRiichiView,
  nextRiichiHand,
  riichiBot,
  riichiSeatsToAct,
  startRiichiMatch,
  type RAction,
  type RiichiBotLevel,
  type RiichiRules,
  type RMatchState,
} from '../../riichi'

/** 真人玩家固定坐座位 0（畫面下方）。 */
export const HUMAN = 0

const DISCARD_DELAY = 650
const CLAIM_DELAY = 300

function newMatch(rules: Partial<RiichiRules>): RMatchState {
  const seed = randomSeed()
  // 起家隨機（用種子決定，重播時一樣）
  return startRiichiMatch({ seed, firstDealer: seed % (rules.players === 3 ? 3 : 4), rules })
}

export function useRiichiGame(level: RiichiBotLevel, rules: Partial<RiichiRules>) {
  const [match, setMatch] = useState<RMatchState>(() => newMatch(rules))
  const rngRef = useRef(createRng(match.config.seed))
  const bot = useMemo(() => riichiBot(level), [level])
  const round = match.round
  const view = useMemo(() => (round ? getRiichiView(round, HUMAN) : null), [round])
  const [paused, setPaused] = useState(false)

  // 輪到機器人時停頓一下再行動
  useEffect(() => {
    if (paused || !round || round.phase === 'ended') return
    const botSeats = riichiSeatsToAct(round).filter((s) => s !== HUMAN)
    if (botSeats.length === 0) return
    // 鳴牌階段：你也能回應時，先等你決定（機器人的回應不會影響你看到的選項）
    const seat = botSeats[0]
    const id = setTimeout(
      () => {
        const action = bot(getRiichiView(round, seat), rngRef.current)
        setMatch((m) => (m.round === round ? { ...m, round: applyRiichiIfLegal(round, action) } : m))
      },
      round.phase === 'discard' ? DISCARD_DELAY : CLAIM_DELAY,
    )
    return () => clearTimeout(id)
  }, [paused, round, bot])

  const act = useCallback((action: RAction) => {
    setMatch((m) => {
      if (!m.round) return m
      const r = applyRiichiIfLegal(m.round, action)
      return r === m.round ? m : { ...m, round: r }
    })
  }, [])

  const next = useCallback(() => setMatch((m) => nextRiichiHand(m)), [])

  const restart = useCallback(() => {
    const m = newMatch(rules)
    rngRef.current = createRng(m.config.seed)
    setMatch(m)
  }, [rules])

  return { match, round, view, act, next, restart, setPaused }
}
