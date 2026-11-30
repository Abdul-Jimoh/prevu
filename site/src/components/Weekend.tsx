"use client";
import { useState } from "react";

type Mode = "official" | "prevu";
// An illustration with round numbers: 10 tokens, a 70% lending limit, a stock that falls from $100 to $60 over a weekend.
const DAYS: Record<Mode, { when: string; text: string; seen: number; loan: number }[]> = {
  official: [
    { when: "Friday 4 pm", text: "The stock closes at $100. The official price stops there until Monday.", seen: 1000, loan: 0 },
    { when: "Saturday", text: "Bad news. The token falls to $60 on Base, but the app still sees $100. Bob buys 10 tokens for $600 and borrows $700.", seen: 1000, loan: 700 },
    { when: "Monday open", text: "The market opens at $60. The app holds $600 of tokens against a $700 loan, and Bob has walked away.", seen: 600, loan: 700 },
  ],
  prevu: [
    { when: "Friday 4 pm", text: "The stock closes at $100. Prevu starts publishing estimates every 30 minutes.", seen: 1000, loan: 0 },
    { when: "Saturday", text: "The token falls to $60. Prevu sees it on the markets that are open, and its safe value never sits above the token's own price: say $57. Bob can borrow at most $399.", seen: 570, loan: 399 },
    { when: "Monday open", text: "The market opens at $60. The app holds $600 of tokens against a $399 loan.", seen: 600, loan: 399 },
  ],
};

export function Weekend() {
  const [mode, setMode] = useState<Mode>("official");
  return (
    <div>
      <p className="small mute" style={{ margin: "0 0 8px" }}>Ada runs a lending app that lends 70% of a stock&apos;s value. What her app reads:</p>
      <div className="toggle" role="group" aria-label="What Ada's lending app reads">
        <button type="button" aria-pressed={mode === "official"} onClick={() => setMode("official")}>The official price</button>
        <button type="button" aria-pressed={mode === "prevu"} onClick={() => setMode("prevu")}>Prevu</button>
      </div>
      <div className="days">
        {DAYS[mode].map((d) => (
          <div className="d" key={d.when}>
            <span className="when">{d.when}</span>
            <p>{d.text}</p>
            <div className="meter" role="img" aria-label={`The app values the tokens at ${d.seen} dollars; the loan is ${d.loan} dollars`}>
              <div><span>App values</span><span className="track"><span className="fill" style={{ width: `${d.seen / 10}%`, display: "block" }} /></span><span className="v">${d.seen}</span></div>
              <div><span>Loan</span><span className="track"><span className="fill loan" style={{ width: `${d.loan / 10}%`, display: "block" }} /></span><span className="v">${d.loan}</span></div>
            </div>
          </div>
        ))}
      </div>
      <p className={`outcome ${mode === "prevu" ? "good" : ""}`} aria-live="polite">
        {mode === "official"
          ? "Ada loses $100 for every 10 tokens, and she couldn't act all weekend."
          : "Nothing lost. Loans that fell past the limit could be closed on Saturday."}
      </p>
      <p className="note">An illustration with round numbers. Real weekend moves are usually smaller; the measured ones are further down.</p>
    </div>
  );
}
