import { useEffect, useMemo, useState } from 'react'
import {
  DRAW_NAMES,
  finalPoints,
  handTitle,
  kindOf,
  ranking,
  riichiAdvice,
  riichiClaimAdvice,
  riichiRecordOf,
  reviewRiichiRound,
  sortHand,
  tileName,
  type RAction,
  type RiichiAdvice,
  type RiichiOdds,
  type RiichiBotLevel,
  type RiichiRules,
  type RMatchState,
  type RRoundState,
  type RSeatView,
  type RView,
  type Tile as TileId,
} from '../../riichi'
import { useAssist } from '../assist'
import { Tile, type TileSize } from '../Tile'
import { HUMAN, useRiichiGame } from './useRiichiGame'
import { KitaView, MeldView, RTile, seatName, seatPos } from './parts'
import { RiichiClaimHint } from './RiichiClaimHint'
import { reviewRiichiInBackground } from './useRiichiReview'
import { useRiichiClaimOdds, useRiichiOdds } from './useRiichiOdds'
import { RiichiOddsText, oddsCell } from './RiichiOddsText'
import { RiichiReplayScreen, resultText } from './RiichiReplayScreen'
import { recordRiichiReview, riichiModeOf, saveRiichiReplay } from '../../riichiStorage'
import './riichi.css'

const WIND = ['東', '南', '西', '北']

const signedPts = (n: number) => (n > 0 ? `+${n}` : `${n}`)


// ─────────────────────────── 座位 ───────────────────────────

function SeatBadge({ sv, seat, view }: { sv: RSeatView; seat: number; view: RView }) {
  const n = view.seats.length
  const active = view.phase === 'discard' && view.turn === seat
  return (
    <div className={`seat-badge${active ? ' active' : ''}`}>
      <span className="seat-wind">{WIND[sv.wind]}</span>
      <span className="seat-name">{seatName(seat, n)}</span>
      {seat === view.dealer && <span className="dealer-chip">莊</span>}
      <span className="seat-score">{sv.score}</span>
      {sv.riichi > 0 && (
        <span className="riichi-stick" title={sv.riichi === 2 ? '雙立直' : '立直'}>
          {sv.riichi === 2 ? '雙立直' : '立直'}
        </span>
      )}
    </div>
  )
}

function Melds({ sv, seat, size, players }: { sv: RSeatView; seat: number; size: TileSize; players: number }) {
  if (sv.melds.length === 0 && sv.kita.length === 0) return null
  return (
    <div className="melds">
      {sv.melds.map((m, i) => (
        <MeldView key={i} m={m} owner={seat} size={size} players={players} />
      ))}
      <KitaView tiles={sv.kita} size={size} />
    </div>
  )
}

function OpponentArea({ seat, view, revealed }: { seat: number; view: RView; revealed?: TileId[] }) {
  const sv = view.seats[seat]
  const n = view.seats.length
  return (
    <section className={`seat-area seat-${seatPos(seat, n)}`} aria-label={seatName(seat, n)}>
      <SeatBadge sv={sv} seat={seat} view={view} />
      {revealed ? (
        <div className="revealed-hand">
          {sortHand(revealed).map((t, i) => (
            <RTile key={i} t={t} size="xs" />
          ))}
        </div>
      ) : (
        <div className="hand-count">
          <Tile back size="xs" /> × {sv.handCount}
        </div>
      )}
      <Melds sv={sv} seat={seat} size="xs" players={n} />
    </section>
  )
}

// ─────────────────────────── 中央 ───────────────────────────

function River({ seat, view }: { seat: number; view: RView }) {
  const sv = view.seats[seat]
  const n = view.seats.length
  const last = sv.river.length - 1
  const pendingHere = view.phase === 'claim' && view.pendingFrom === seat && view.pendingKind === 'discard'
  return (
    <div className={`river river-${seatPos(seat, n)} riichi-river`} aria-label={`${seatName(seat, n)}的牌河`}>
      {sv.river.map((r, i) => (
        <RTile
          key={i}
          t={r.tile}
          size="xs"
          dim={r.claimed}
          sideways={i === sv.riichiIndex}
          highlight={pendingHere && i === last}
          note={r.claimed ? '被拿走了' : r.tsumogiri ? '摸切' : undefined}
        />
      ))}
    </div>
  )
}

function DoraBox({ view }: { view: RView }) {
  return (
    <div className="dora-box" aria-label="寶牌指示牌">
      <span className="dora-label">寶牌指示</span>
      <span className="dora-tiles">
        {[0, 1, 2, 3, 4].map((i) =>
          i < view.doraIndicators.length ? <RTile key={i} t={view.doraIndicators[i]} size="xs" /> : <Tile key={i} back size="xs" />,
        )}
      </span>
    </div>
  )
}

function Center({ view, match }: { view: RView; match: RMatchState }) {
  return (
    <div className={`center${view.seats.length === 3 ? ' sanma' : ''}`}>
      {view.seats.map((_sv, s) => (
        <River key={s} seat={s} view={view} />
      ))}
      <div className="center-info">
        <div className="center-round">{handTitle(match.roundWind, match.handIndex, match.honba)}</div>
        <DoraBox view={view} />
        <div className="wall-left">
          剩 <strong>{view.wallLeft}</strong> 張
        </div>
        <div className="sticks">
          <span title={`本場：每本場和了多 ${view.rules.honbaPoints} 點`}>本場 {view.honba}</span>
          <span title="供託：桌上的立直棒，下一個和了的人拿走">供託 {view.kyoutaku}</span>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────── 自己 ───────────────────────────

const discardsOf = (v: RView) => v.legal.filter((a): a is Extract<RAction, { type: 'discard' }> => a.type === 'discard')

function HintPanel({ advice, kind, odds }: { advice: RiichiAdvice; kind: TileId | null; odds: Map<TileId, RiichiOdds> | null }) {
  const opt = advice.options.find((o) => o.kind === (kind ?? advice.recommended)) ?? advice.options[0]
  const isRec = opt.kind === advice.recommended
  const top = advice.options.slice(0, 4)
  if (!top.includes(opt)) top[top.length - 1] = opt
  const topRate = odds ? Math.max(...[...odds.values()].map((o) => o.winRate)) : null
  return (
    <div className="riichi-hint" role="status">
      <p className="riichi-hint-title">
        {isRec ? '建議打' : '打'} <strong>{tileName(opt.tile)}</strong>：
        {opt.shanten === 0 ? '聽牌' : `${opt.shanten} 向聽`}
        {opt.shanten > 0 && `，進張 ${opt.effectiveCount} 張`}
        {advice.threats.length > 0 && `，危險度 ${opt.danger === 0 ? '現物（安全）' : Math.round(opt.danger * 100) + '%'}`}
        {opt.doraLoss > 0 && `，會打掉 ${opt.doraLoss} 張寶牌`}
        {opt.paoSeat !== null && <span className="riichi-warn">，打出去被碰要包牌</span>}
      </p>
      {opt.waits.length > 0 && (
        <ul className="riichi-waits">
          {opt.waits.map((w) => (
            <li key={w.kind}>
              <Tile tile={w.kind} size="xs" /> 剩 {w.left} 張・
              {w.furiten ? '振聽（只能自摸）' : w.damaYaku ? `有役，默聽 ${w.damaPoints}` : '沒有役'}
              {w.riichiPoints && `・立直 ${w.riichiPoints}`}
            </li>
          ))}
        </ul>
      )}
      <RiichiOddsText odds={odds} kind={opt.kind} />
      {isRec ? <p className="riichi-hint-reason">{advice.reason}</p> : <p className="riichi-hint-reason">建議打 {tileName(advice.options.find((o) => o.kind === advice.recommended)!.tile)}。{advice.reason}</p>}
      <table className="riichi-options">
        <thead>
          <tr>
            <th>打</th>
            <th>向聽</th>
            <th>進張</th>
            {advice.threats.length > 0 && <th>危險度</th>}
            <th>和了率</th>
          </tr>
        </thead>
        <tbody>
          {top.map((o) => (
            <tr key={o.kind} className={o.kind === advice.recommended ? 'rec' : undefined}>
              <td>
                <RTile t={o.tile} size="xs" />
              </td>
              <td>{o.shanten === 0 ? '聽' : o.shanten}</td>
              <td>{o.effectiveCount}</td>
              {advice.threats.length > 0 && <td>{o.danger === 0 ? '現物' : `${Math.round(o.danger * 100)}%`}</td>}
              {oddsCell(odds?.get(o.kind) ?? null, odds !== null, topRate)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function callLabel(a: RAction, tile: TileId | null): string {
  const tiles = (ts: TileId[]) => ts.map(tileName).join('')
  switch (a.type) {
    case 'ron':
      return '榮和'
    case 'pon':
      return `碰（${tiles(a.tiles)}）`
    case 'chi':
      return `吃（${tiles(sortHand([...a.tiles, ...(tile !== null ? [tile] : [])]))}）`
    case 'minkan':
      return '槓'
    case 'pass':
      return '過'
    default:
      return a.type
  }
}

function PlayerArea({ view, act, hintOn, claimOn }: { view: RView; act: (a: RAction) => void; hintOn: boolean; claimOn: boolean }) {
  const me = view.seats[HUMAN]
  const n = view.seats.length
  const [selected, setSelected] = useState<TileId | null>(null)
  const [riichiMode, setRiichiMode] = useState(false)
  const myTurn = view.phase === 'discard' && view.turn === HUMAN
  const discards = discardsOf(view)
  const riichiTiles = new Set(discards.filter((a) => a.riichi).map((a) => a.tile))
  const plainTiles = new Set(discards.filter((a) => !a.riichi).map((a) => a.tile))
  const advice = useMemo(() => (hintOn && myTurn && me.riichi === 0 ? riichiAdvice(view) : null), [hintOn, myTurn, me.riichi, view])
  const claimAdvice = useMemo(() => (claimOn && view.phase === 'claim' && view.legal.length > 0 ? riichiClaimAdvice(view) : null), [claimOn, view])
  const suggested = claimAdvice ? JSON.stringify(claimAdvice.options[claimAdvice.recommended].action) : null
  const odds = useRiichiOdds(advice ? view : null, advice ? advice.options.map((o) => o.kind) : null)
  const claimOdds = useRiichiClaimOdds(claimAdvice ? view : null, claimAdvice)

  useEffect(() => {
    setSelected(null)
    setRiichiMode(false)
  }, [view.turn, view.phase, view.hand.length])

  // 立直後沒有其他選擇時自動摸切
  useEffect(() => {
    if (!myTurn || me.riichi === 0 || view.legal.length !== 1) return
    const id = setTimeout(() => act(view.legal[0]), 550)
    return () => clearTimeout(id)
  }, [myTurn, me.riichi, view.legal, act])

  let hand = [...view.hand]
  let drawn: TileId | null = null
  if (view.drewThisTurn && view.lastDrawn !== null) {
    drawn = view.lastDrawn
    hand.splice(hand.lastIndexOf(drawn), 1)
  }
  hand = sortHand(hand)

  const canClick = (t: TileId) => myTurn && (riichiMode ? riichiTiles.has(t) : plainTiles.has(t))
  const click = (t: TileId) => {
    if (!canClick(t)) return
    if (selected === t) {
      act({ type: 'discard', seat: HUMAN, tile: t, riichi: riichiMode || undefined })
      return
    }
    setSelected(t)
  }
  const rec = advice?.options.find((o) => o.kind === advice.recommended)?.tile ?? null
  const tileEl = (t: TileId, key: string) => (
    <RTile
      key={key}
      t={t}
      size="lg"
      selected={selected === t}
      onClick={canClick(t) ? () => click(t) : undefined}
      dim={myTurn && !canClick(t)}
      mark={rec === t ? '建議' : riichiMode && riichiTiles.has(t) ? '立直' : undefined}
    />
  )
  const special = view.legal.filter((a) => a.type === 'tsumo' || a.type === 'kita' || a.type === 'ankan' || a.type === 'kakan' || a.type === 'kyuushu')
  const kitaSuggested = !!advice?.kita
  const claims = view.phase === 'claim' ? view.legal : []

  return (
    <section className="seat-area seat-bottom" aria-label="你的手牌">
      <SeatBadge sv={me} seat={HUMAN} view={view} />
      <Melds sv={me} seat={HUMAN} size="sm" players={n} />
      <div className="hand-wrap">
        {advice && selected !== null && <HintPanel advice={advice} kind={kindOf(selected)} odds={odds} />}
        {claims.length > 0 && (
          <div className="claim-choices" role="group" aria-label="可以鳴牌或榮和">
            <span className="claim-title">{seatName(view.pendingFrom!, n)}打出 {tileName(view.pendingTile!)}：</span>
            {claims.map((a, i) => (
              <button
                key={i}
                type="button"
                className={`${a.type === 'ron' ? 'action win' : a.type === 'pass' ? 'action subtle' : 'action'}${suggested === JSON.stringify(a) ? ' suggested' : ''}`}
                onClick={() => act(a)}
              >
                {view.pendingKind === 'kita' && a.type === 'ron' ? '搶北（榮和）' : view.pendingKind !== 'discard' && a.type === 'ron' ? '搶槓' : callLabel(a, view.pendingTile)}
              </button>
            ))}
            {claimAdvice && <RiichiClaimHint advice={claimAdvice} odds={claimOdds} />}
          </div>
        )}
        <div className="my-hand">
          {hand.map((t, i) => tileEl(t, `${t}-${i}`))}
          {drawn !== null && <span className="drawn-slot">{tileEl(drawn, 'drawn')}</span>}
        </div>
      </div>
      <div className="action-bar">
        {view.waits.length > 0 && view.phase !== 'discard' && (
          <span className="action-hint">
            聽 {view.waits.map((w) => tileName(w)).join('、')}
            {view.furiten && '（振聽：不能榮和）'}
          </span>
        )}
        {myTurn &&
          special.map((a, i) => (
            <button key={i} type="button" className={`${a.type === 'tsumo' ? 'action win' : 'action'}${a.type === 'kita' && kitaSuggested ? ' suggested' : ''}`} onClick={() => act(a)}>
              {a.type === 'tsumo' && '自摸'}
              {a.type === 'kita' && '拔北'}
              {a.type === 'ankan' && `暗槓 ${tileName(a.kind)}`}
              {a.type === 'kakan' && `加槓 ${tileName(a.kind)}`}
              {a.type === 'kyuushu' && '九種九牌（流局）'}
            </button>
          ))}
        {myTurn && riichiTiles.size > 0 && (
          <button type="button" className={`action${riichiMode ? ' primary' : ''}`} aria-pressed={riichiMode} onClick={() => { setRiichiMode((r) => !r); setSelected(null) }}>
            {riichiMode ? '取消立直' : '立直'}
          </button>
        )}
        {myTurn && selected !== null && (
          <button type="button" className="action primary" onClick={() => click(selected)}>
            {riichiMode ? '立直，打出' : '打出'} {tileName(selected)}
          </button>
        )}
        {myTurn && selected === null && me.riichi === 0 && (
          <span className="action-hint">
            {riichiMode ? '選一張打出後聽牌的牌宣告立直' : advice?.kita ? `建議${advice.reason}` : advice ? `建議打 ${tileName(advice.options.find((o) => o.kind === advice.recommended)!.tile)}：${advice.reason}（點牌看分析）` : '輪到你：點一張牌選取，再點一次打出'}
          </span>
        )}
        {myTurn && me.riichi > 0 && <span className="action-hint">立直中：自動摸切</span>}
        {!myTurn && claims.length === 0 && view.phase !== 'ended' && (
          <span className="action-hint">{view.phase === 'claim' ? '等其他家決定要不要鳴牌…' : `等${seatName(view.turn, n)}…`}</span>
        )}
      </div>
    </section>
  )
}

// ─────────────────────────── 結算 ───────────────────────────

function ResultDialog({
  round,
  onNext,
  onLeave,
  onReview,
  onReplay,
}: {
  round: RRoundState
  onNext: () => void
  onLeave: () => void
  onReview: () => void
  onReplay: () => void
}) {
  const r = round.result!
  const n = round.players.length
  const dealer = round.config.dealer
  return (
    <div className="dialog-backdrop">
      <div className="dialog riichi-result" role="dialog" aria-modal="true" aria-labelledby="riichi-result-title">
        {r.type === 'agari' ? (
          r.wins.map((w, i) => {
            const p = round.players[w.winner]
            const hand = w.loser === null ? p.hand : [...p.hand, w.tile]
            const res = w.result
            return (
              <section key={i} className="riichi-win">
                <h2 id={i === 0 ? 'riichi-result-title' : undefined}>
                  {seatName(w.winner, n)}
                  {w.loser === null ? '自摸' : `榮和（${seatName(w.loser, n)}放銃）`}
                </h2>
                <div className="result-hand">
                  {sortHand(hand.filter((_, k) => k !== hand.lastIndexOf(w.tile))).map((t, k) => (
                    <RTile key={k} t={t} size="sm" />
                  ))}
                  <span className="win-tile">
                    <RTile t={w.tile} size="sm" highlight />
                  </span>
                  {p.melds.map((m, k) => (
                    <MeldView key={k} m={m} owner={w.winner} size="sm" players={n} />
                  ))}
                  <KitaView tiles={p.kita} size="sm" />
                </div>
                <table className="tai-table">
                  <tbody>
                    {res.yaku.map((y) => (
                      <tr key={y.name}>
                        <td>{y.name}</td>
                        <td>{y.yakuman ? (y.yakuman > 1 ? `${y.yakuman} 倍役滿` : '役滿') : `${y.han} 翻`}</td>
                      </tr>
                    ))}
                    {res.dora > 0 && (
                      <tr>
                        <td>寶牌</td>
                        <td>{res.dora} 翻</td>
                      </tr>
                    )}
                    {res.aka > 0 && (
                      <tr>
                        <td>赤寶牌</td>
                        <td>{res.aka} 翻</td>
                      </tr>
                    )}
                    {res.kita > 0 && (
                      <tr>
                        <td>北寶（拔北）</td>
                        <td>{res.kita} 翻</td>
                      </tr>
                    )}
                    {res.ura > 0 && (
                      <tr>
                        <td>裏寶牌</td>
                        <td>{res.ura} 翻</td>
                      </tr>
                    )}
                    <tr className="total">
                      <td>{res.yakuman > 0 ? (res.limit ?? '役滿') : `${res.han} 翻 ${res.fu} 符${res.limit ? `・${res.limit}` : ''}`}</td>
                      <td>{w.deltas[w.winner]} 點</td>
                    </tr>
                  </tbody>
                </table>
                {w.pao?.map((x) => (
                  <p key={x.yaku} className="riichi-pao-note">
                    包牌：{x.yaku}由{seatName(x.seat, n)}負責（讓役滿確定的那張是他打的），
                    {w.loser === null ? '自摸的這一份由他一個人付' : w.loser === x.seat ? '這一份由他全付' : `這一份由他和${seatName(w.loser, n)}各付一半`}。
                  </p>
                ))}
                {res.fuItems.length > 0 && res.yakuman === 0 && res.han < 5 && (
                  <p className="fu-note">符：{res.fuItems.map((f) => `${f.name} ${f.fu}`).join('、')}（進位到 10）</p>
                )}
              </section>
            )
          })
        ) : (
          <section>
            <h2 id="riichi-result-title">{DRAW_NAMES[r.reason]}</h2>
            {r.reason === 'exhaustive' && (
              <p>
                聽牌：{r.tenpai.map((t, s) => (t ? seatName(s, n) : null)).filter(Boolean).join('、') || '沒有人'}
                {r.nagashi.length > 0 && `；流局滿貫：${r.nagashi.map((x) => seatName(x, n)).join('、')}`}
              </p>
            )}
          </section>
        )}
        {r.type === 'agari' && r.uraIndicators.length > 0 && (
          <p className="ura-line">
            裏寶牌指示：
            {r.uraIndicators.map((t, i) => (
              <RTile key={i} t={t} size="xs" />
            ))}
          </p>
        )}
        <ul className="payments">
          {round.players.map((_p, s) => (
            <li key={s} className={s === HUMAN ? 'me' : undefined}>
              <span>
                {seatName(s, n)}
                {s === dealer && '（莊）'}
              </span>
              <strong className={r.deltas[s] < 0 ? 'neg' : r.deltas[s] > 0 ? 'pos' : ''}>{signedPts(r.deltas[s])}</strong>
              <span>→ {round.scores[s]}</span>
            </li>
          ))}
        </ul>
        <div className="dialog-actions">
          <button type="button" className="action" onClick={onLeave}>
            離開
          </button>
          <button type="button" className="action" onClick={onReplay}>
            復盤
          </button>
          <button type="button" className="action" onClick={onReview}>
            看牌桌
          </button>
          <button type="button" className="action primary" onClick={onNext} autoFocus>
            下一局
          </button>
        </div>
      </div>
    </div>
  )
}

function FinalScreen({ match, onRestart, onExit }: { match: RMatchState; onRestart: () => void; onExit: () => void }) {
  const order = ranking(match.scores, match.firstDealer)
  const pts = finalPoints(match)
  const n = match.rules.players
  return (
    <main className="setup">
      <header className="setup-header">
        <h1>對局結束</h1>
        <p>共打了 {match.history.length} 局。成績 = (點數 − 返點 {match.rules.returnPoints}) ÷ 1000 + 順位馬。</p>
      </header>
      <table className="tai-table ranking">
        <thead>
          <tr>
            <th>名次</th>
            <th>玩家</th>
            <th>點數</th>
            <th>成績</th>
          </tr>
        </thead>
        <tbody>
          {order.map((s, i) => (
            <tr key={s} className={s === HUMAN ? 'me' : undefined}>
              <td>{i + 1}</td>
              <td>{seatName(s, n)}</td>
              <td>{match.scores[s]}</td>
              <td>{pts[s] > 0 ? `+${pts[s]}` : pts[s]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="setup-actions">
        <button type="button" onClick={onExit}>
          回主畫面
        </button>
        <button type="button" className="primary" onClick={onRestart}>
          再來一場
        </button>
      </div>
    </main>
  )
}

// ─────────────────────────── 畫面 ───────────────────────────

export function RiichiTableScreen({ level, rules, onExit }: { level: RiichiBotLevel; rules: Partial<RiichiRules>; onExit: () => void }) {
  const { match, round, view, act, next, restart } = useRiichiGame(level, rules)
  const [assist, updateAssist] = useAssist()
  const [reviewing, setReviewing] = useState(false)
  const [confirmExit, setConfirmExit] = useState(false)

  const [replaying, setReplaying] = useState(false)

  useEffect(() => setReviewing(false), [round])

  // 每打完一局：存牌譜、復盤，把失誤加進統計（同一局只記一次）
  const ended = round?.phase === 'ended' ? round : null
  const handId = `${match.config.seed}:${match.handNumber}`
  useEffect(() => {
    if (!ended) return
    let record: ReturnType<typeof riichiRecordOf>
    try {
      record = riichiRecordOf(ended)
    } catch (e) {
      console.error('日麻牌譜建立失敗', e)
      return
    }
    // 含和了率模擬的完整復盤在背景執行緒做（大約一兩秒），算完才存牌譜、記進錯誤統計
    reviewRiichiInBackground(record)
      .catch((e) => {
        console.error('和了率模擬失敗，改用快速分級', e)
        return reviewRiichiRound(record, HUMAN)
      })
      .then((review) => {
        const dealer = ended.config.dealer === HUMAN
        const r = ended.result!
        saveRiichiReplay({
          id: handId,
          at: Date.now(),
          roundLabel: handTitle(ended.config.roundWind, ended.config.handIndex, ended.config.honba),
          resultText: resultText(ended),
          delta: r.deltas[HUMAN],
          dealer,
          counts: review.counts,
          record,
        }, riichiModeOf(ended.rules.players))
        recordRiichiReview(handId, review, dealer, riichiModeOf(ended.rules.players))
      })
      .catch((e) => console.error('日麻復盤失敗', e))
  }, [ended, handId])

  if (match.finished || !round || !view) return <FinalScreen match={match} onRestart={restart} onExit={onExit} />

  const length = match.rules.length === 'tonpuu' ? '東風戰' : '半莊戰'
  const n = match.rules.players
  return (
    <div className="table-page riichi-page">
      <header className="table-header banner">
        <div className="banner-side">
          <button type="button" className="link-button" onClick={() => (round.phase === 'ended' ? onExit() : setConfirmExit(true))}>
            ← 離開
          </button>
          <span className="table-meta">{n === 3 ? '三人麻將' : '日本麻將'}・{length}</span>
        </div>
        <span className="table-title round-banner">
          <span className="round-banner-text">{handTitle(match.roundWind, match.handIndex, match.honba)}</span>
        </span>
        <div className="banner-side right">
          <button type="button" className="decor-button on-felt" aria-pressed={assist.discardHint} onClick={() => updateAssist({ discardHint: !assist.discardHint, claimHint: !assist.discardHint })}>
            <span>{assist.discardHint ? '建議開' : '建議關'}</span>
          </button>
        </div>
      </header>
      <div className="table-layout">
        <div className="table">
          {(n === 3 ? [2, 1] : [2, 3, 1]).map((r) => {
            const seat = (HUMAN + r) % n
            return <OpponentArea key={seat} seat={seat} view={view} revealed={reviewing ? round.players[seat].hand : undefined} />
          })}
          <Center view={view} match={match} />
          <PlayerArea view={view} act={act} hintOn={assist.discardHint} claimOn={assist.claimHint} />
        </div>
      </div>
      {round.result && !reviewing && !replaying && (
        <ResultDialog round={round} onNext={next} onLeave={onExit} onReview={() => setReviewing(true)} onReplay={() => setReplaying(true)} />
      )}
      {replaying && round.phase === 'ended' && (
        <RiichiReplayScreen record={riichiRecordOf(round)} title={handTitle(round.config.roundWind, round.config.handIndex, round.config.honba)} onClose={() => setReplaying(false)} />
      )}
      {reviewing && (
        <div className="review-bar" role="region" aria-label="檢視對局">
          <span className="review-note">檢視對局：所有人的手牌都攤開了</span>
          <div className="review-actions">
            <button type="button" className="action" onClick={() => setReviewing(false)}>
              回到結算
            </button>
            <button type="button" className="action primary" onClick={next}>
              下一局
            </button>
          </div>
        </div>
      )}
      {confirmExit && (
        <div className="dialog-backdrop">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="riichi-exit-title">
            <h2 id="riichi-exit-title">要離開這場對局嗎？</h2>
            <p>日麻對局不算籌碼，離開後這場的點數不會保存。</p>
            <div className="dialog-actions">
              <button type="button" className="action" onClick={onExit}>
                離開
              </button>
              <button type="button" className="action primary" onClick={() => setConfirmExit(false)} autoFocus>
                繼續打
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
