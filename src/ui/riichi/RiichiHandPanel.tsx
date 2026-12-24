/**
 * 手牌分析頁的日麻部分（四麻、三麻）：輸入框（或截圖辨識的結果）→ 日麻規則引擎的分析。
 * 截圖辨識在父層做，結果用 recognized 傳進來（nonce 變了就把輸入框換成辨識結果）。
 */
import { useEffect, useState } from "react";
import { tileName, type RMeld, type Tile as TileId } from "../../riichi";
import { analyzeRiichiHand } from "../../recognize/riichiHand";
import {
  checkRiichiHand,
  formatRiichiMelds,
  formatRiichiTiles,
  tryParseRiichi,
  tryParseRiichiMelds,
  type RecognizedRiichiHand,
} from "../../recognize/riichiParse";
import { KitaView, MeldView, RTile } from "./parts";
import "./riichi.css";

const WINDS = ["東", "南", "西", "北"];
const afterText = (s: number) =>
  s < 0 ? "和牌" : s === 0 ? "聽牌" : `${s} 向聽`;

function Tiles({
  tiles,
  size = "sm",
}: {
  tiles: readonly TileId[];
  size?: "xs" | "sm" | "md";
}) {
  return (
    <span className="tile-row">
      {tiles.map((t, i) => (
        <RTile key={i} t={t} size={size} />
      ))}
    </span>
  );
}

export function RiichiHandPanel({
  players,
  recognized,
}: {
  players: 3 | 4;
  recognized: { data: RecognizedRiichiHand; nonce: number } | null;
}) {
  const [handText, setHandText] = useState("");
  const [meldText, setMeldText] = useState("");
  const [doraText, setDoraText] = useState("");
  const [kitaCount, setKitaCount] = useState(0);
  const [seatWind, setSeatWind] = useState(2);
  const [roundWind, setRoundWind] = useState(0);

  useEffect(() => {
    if (!recognized) return;
    const d = recognized.data;
    setHandText(formatRiichiTiles(d.hand));
    setMeldText(formatRiichiMelds(d.melds));
    setDoraText(formatRiichiTiles(d.doraIndicators));
    setKitaCount(d.kita.length);
    setSeatWind(d.seatWind ?? 2);
    setRoundWind(d.roundWind ?? 0);
  }, [recognized]);

  const hand = tryParseRiichi(handText);
  const melds = tryParseRiichiMelds(meldText);
  const dora = tryParseRiichi(doraText);
  const parsedOk = hand !== null && melds !== null && dora !== null;
  const kita: TileId[] = players === 3 ? new Array(kitaCount).fill(30) : [];
  const ready = parsedOk && hand!.length > 0;
  const meldList: RMeld[] = melds ?? [];
  const problems = ready
    ? checkRiichiHand(hand!, meldList, players, dora!, kita)
    : [];
  // 分析只要幾毫秒，每次輸入直接重算
  const analysis = ready
    ? analyzeRiichiHand({
        hand: hand!,
        melds: meldList,
        doraIndicators: dora!,
        kita,
        seatWind: seatWind % players,
        roundWind,
        players,
      })
    : null;
  const winds = WINDS.slice(0, players);

  return (
    <>
      <section aria-labelledby="ha-input">
        <h2 id="ha-input">手牌</h2>
        <p className="section-note">
          簡寫：m 萬、p 筒、s 條、z 字（1–7 = 東南西北中發白），
          <code>0m 0p 0s</code> 是赤五。例如 <code>123m 406p 789s 11z</code>
          。副露每組用逗號分開，暗槓前面加「暗」，例如{" "}
          <code>555z，暗1111m</code>。
          {players === 3 && " 三人麻將沒有二到八萬。"}
        </p>
        <div className="ha-fields">
          <label>
            暗手
            <input
              value={handText}
              onChange={(e) => setHandText(e.target.value)}
              placeholder="123m 406p 789s 1122z …"
              aria-invalid={hand === null}
            />
          </label>
          <label>
            副露
            <input
              value={meldText}
              onChange={(e) => setMeldText(e.target.value)}
              placeholder="555z，暗1111m"
              aria-invalid={melds === null}
            />
          </label>
          <label>
            寶牌指示牌
            <input
              value={doraText}
              onChange={(e) => setDoraText(e.target.value)}
              placeholder="3p"
              aria-invalid={dora === null}
            />
          </label>
          {players === 3 && (
            <label>
              拔北
              <select
                value={kitaCount}
                onChange={(e) => setKitaCount(Number(e.target.value))}
              >
                {[0, 1, 2, 3, 4].map((x) => (
                  <option key={x} value={x}>
                    {x} 張
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            自風
            <select
              value={seatWind % players}
              onChange={(e) => setSeatWind(Number(e.target.value))}
            >
              {winds.map((w, i) => (
                <option key={w} value={i}>
                  {w}
                  {i === 0 ? "（莊家）" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            場風
            <select
              value={roundWind}
              onChange={(e) => setRoundWind(Number(e.target.value))}
            >
              {WINDS.slice(0, 2).map((w, i) => (
                <option key={w} value={i}>
                  {w}場
                </option>
              ))}
            </select>
          </label>
        </div>
        {!parsedOk && (
          <p className="shop-message no">
            有看不懂的牌或副露，請檢查格式（例如 1–9m、0p、1–7z；副露要成組）。
          </p>
        )}
        {ready && (
          <div className="ha-tiles">
            <Tiles tiles={hand!} size="md" />
            {meldList.map((m, i) => (
              <MeldView key={i} m={m} owner={0} size="sm" players={players} />
            ))}
            <KitaView tiles={kita} size="sm" />
            {dora!.length > 0 && (
              <span className="ha-dora">
                寶牌指示 <Tiles tiles={dora!} size="xs" />
              </span>
            )}
          </div>
        )}
        {problems.length > 0 && (
          <ul className="ha-warnings">
            {problems.map((p) => (
              <li key={p}>⚠ {p}</li>
            ))}
          </ul>
        )}
      </section>

      {analysis && (
        <section aria-labelledby="ha-result">
          <h2 id="ha-result">分析</h2>
          {analysis.kind === "invalid" && <p>{analysis.reason}</p>}
          {analysis.kind === "win" &&
            (analysis.result ? (
              <p className="ha-win">
                已經和牌了！自摸{" "}
                {analysis.result.yaku.map((y) => y.name).join("、")}
                {analysis.result.yakuman > 0
                  ? `（${analysis.result.limit ?? "役滿"}）`
                  : `（${analysis.result.han} 翻 ${analysis.result.fu} 符）`}
                ，{analysis.points}
              </p>
            ) : (
              <p>
                牌型已經和了，但是沒有役（不立直、不是門前自摸的話不能和）。
              </p>
            ))}
          {analysis.kind === "wait" && (
            <div>
              <p>
                目前 <strong>{afterText(analysis.shanten)}</strong>
                {analysis.shanten === 0
                  ? `，還剩 ${analysis.effectiveCount} 張`
                  : `，有效進張 ${analysis.effective.length} 種、${analysis.effectiveCount} 張`}
              </p>
              {analysis.shanten === 0 ? (
                <ul className="riichi-waits">
                  {analysis.waits.map((w) => (
                    <li key={w.kind}>
                      <RTile t={w.kind} size="xs" /> 剩 {w.left} 張・
                      {w.damaYaku
                        ? `有役，默聽 ${w.damaPoints}`
                        : "沒有役（要立直或門前自摸）"}
                      {w.riichiPoints && `・立直 ${w.riichiPoints}`}
                    </li>
                  ))}
                </ul>
              ) : (
                <Tiles tiles={analysis.effective} />
              )}
            </div>
          )}
          {analysis.kind === "discard" && (
            <>
              <p className="replay-rec">
                {analysis.advice.kita ? (
                  analysis.advice.reason
                ) : (
                  <>
                    建議：打
                    {tileName(
                      analysis.advice.options.find(
                        (o) => o.kind === analysis.advice.recommended,
                      )!.tile,
                    )}
                    。{analysis.advice.reason}
                  </>
                )}
              </p>
              <div className="riichi-ha-scroll">
                <table className="stat-table ha-table riichi-ha-table">
                  <thead>
                    <tr>
                      <th>打</th>
                      <th>打完</th>
                      <th>進張</th>
                      <th>聽牌／摸到這些會前進</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.advice.options.slice(0, 8).map((o) => (
                      <tr
                        key={o.kind}
                        className={
                          !analysis.advice.kita &&
                          o.kind === analysis.advice.recommended
                            ? "best"
                            : undefined
                        }
                      >
                        <td>
                          <RTile t={o.tile} size="sm" />
                          {!analysis.advice.kita &&
                            o.kind === analysis.advice.recommended && (
                              <span className="badge">建議</span>
                            )}
                          {o.doraLoss > 0 && (
                            <span className="riichi-note">（寶牌）</span>
                          )}
                        </td>
                        <td>{afterText(o.shanten)}</td>
                        <td>
                          {o.effective.length} 種 {o.effectiveCount} 張
                        </td>
                        <td>
                          {o.shanten === 0 ? (
                            <>
                              聽{" "}
                              {o.waits
                                .map(
                                  (w) =>
                                    `${tileName(w.kind)}（${w.damaYaku ? `默聽 ${w.damaPoints}` : "沒役"}${w.riichiPoints ? `・立直 ${w.riichiPoints}` : ""}）`,
                                )
                                .join("、")}
                            </>
                          ) : (
                            <Tiles tiles={o.effective} size="xs" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="section-note">
            只看得到這一手牌，所以只算進攻效率、役和點數（點數是榮和、不含裏寶牌和一發）；放銃危險度要看牌河，請在對局中用出牌建議。
          </p>
        </section>
      )}
    </>
  );
}
