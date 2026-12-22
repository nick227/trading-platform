// Fail-closed privacy controls for V2 Member Profiles (matches V2_MEMBER_PROFILES_SPEC.md §3 & §6.3).
// Every sensitive opt-in defaults to false; account size, share quantities, and live open positions are always private.
import { useId, useState } from 'react'
import './memberProfiles.css'

export const DEFAULT_MEMBER_PRIVACY = Object.freeze({
  visibility: 'private',
  showProcessScore: false,
  showRuleStreak: false,
  showRMultiples: false,
  showClosedRecaps: false,
  recapDelayMode: 'next_session',
  showDollarPnl: false,
  showBrokerVerified: true,
})

function normalizePrivacy(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  return {
    visibility: src.visibility === 'public' ? 'public' : 'private',
    showProcessScore: src.showProcessScore === true,
    showRuleStreak: src.showRuleStreak === true,
    showRMultiples: src.showRMultiples === true,
    showClosedRecaps: src.showClosedRecaps === true,
    recapDelayMode: src.recapDelayMode === 'after_close' ? 'after_close' : 'next_session',
    showDollarPnl: src.showDollarPnl === true,
    showBrokerVerified: src.showBrokerVerified !== undefined ? src.showBrokerVerified === true : true,
  }
}

export function MemberProfilePrivacyPanel({
  value = null,
  verification = null,
  onChange = null,
  onSave = null,
  saving = false,
  savedMessage = null,
  error = null,
}) {
  const [internal, setInternal] = useState(() => normalizePrivacy(value))
  const groupId = useId()
  const state = value != null ? normalizePrivacy(value) : internal

  const update = (patch) => {
    const next = { ...state, ...patch }
    if (value == null) setInternal(next)
    onChange?.(next)
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    onSave?.(state)
  }

  const tier = verification?.tier ?? 'none'
  const verifiedPreview = tier === 'paper_verified'
    ? (verification.label ?? 'Paper broker-synced · Alpaca Paper')
    : tier === 'live_verified'
      ? (verification.label ?? 'Broker-verified · Live')
      : 'Not verified yet (connect a broker and sync fills)'

  return (
    <section
      className="mp-privacy"
      data-theme="dark"
      aria-label="Profile privacy settings"
    >
      <form onSubmit={handleSubmit}>
        <div className="mp-band">
          <div className="mp-section-head">
            <h3 className="mp-section-label">Visibility</h3>
          </div>
          <fieldset className="mp-fieldset">
            <legend className="mp-toggle-hint">Profile visibility defaults to private until you opt in.</legend>
            <div className="mp-radio-row">
              <label className="mp-radio-label">
                <input
                  type="radio"
                  name={`${groupId}-visibility`}
                  value="private"
                  checked={state.visibility === 'private'}
                  onChange={() => update({ visibility: 'private' })}
                />
                <span>Private (only you)</span>
              </label>
              <label className="mp-radio-label">
                <input
                  type="radio"
                  name={`${groupId}-visibility`}
                  value="public"
                  checked={state.visibility === 'public'}
                  onChange={() => update({ visibility: 'public' })}
                />
                <span>Public (anyone with link)</span>
              </label>
            </div>
          </fieldset>
        </div>

        <div className="mp-band">
          <div className="mp-section-head">
            <h3 className="mp-section-label">What others can see</h3>
          </div>

          <div className="mp-toggle-list">
            <div className="mp-toggle-item">
              <label className="mp-toggle-row">
                <input
                  type="checkbox"
                  checked={state.showProcessScore}
                  onChange={(e) => update({ showProcessScore: e.target.checked })}
                />
                <span className="mp-toggle-copy">
                  <span>Process score</span>
                  <span className="mp-toggle-hint">Share 30-day clean-day percentage (off by default).</span>
                </span>
              </label>
            </div>

            <div className="mp-toggle-item">
              <label className="mp-toggle-row">
                <input
                  type="checkbox"
                  checked={state.showRuleStreak}
                  onChange={(e) => update({ showRuleStreak: e.target.checked })}
                />
                <span className="mp-toggle-copy">
                  <span>Rule streak</span>
                  <span className="mp-toggle-hint">Share consecutive clean traded sessions (off by default).</span>
                </span>
              </label>
            </div>

            <div className="mp-toggle-item">
              <label className="mp-toggle-row">
                <input
                  type="checkbox"
                  checked={state.showRMultiples}
                  onChange={(e) => update({ showRMultiples: e.target.checked })}
                />
                <span className="mp-toggle-copy">
                  <span>R-multiples</span>
                  <span className="mp-toggle-hint">Share average R and per-recap results relative to planned risk (off by default).</span>
                </span>
              </label>
            </div>

            <div className="mp-toggle-item">
              <label className="mp-toggle-row">
                <input
                  type="checkbox"
                  checked={state.showClosedRecaps}
                  onChange={(e) => update({ showClosedRecaps: e.target.checked })}
                />
                <span className="mp-toggle-copy">
                  <span>Closed-only trade recaps</span>
                  <span className="mp-toggle-hint">Share published recaps after exit only (off by default).</span>
                </span>
              </label>
              {state.showClosedRecaps && (
                <div className="mp-sub-options" role="radiogroup" aria-label="Recap delay">
                  <span>Recap delay:</span>
                  <label className="mp-radio-label">
                    <input
                      type="radio"
                      name={`${groupId}-delay`}
                      value="next_session"
                      checked={state.recapDelayMode === 'next_session'}
                      onChange={() => update({ recapDelayMode: 'next_session' })}
                    />
                    <span>Next session (default)</span>
                  </label>
                  <label className="mp-radio-label">
                    <input
                      type="radio"
                      name={`${groupId}-delay`}
                      value="after_close"
                      checked={state.recapDelayMode === 'after_close'}
                      onChange={() => update({ recapDelayMode: 'after_close' })}
                    />
                    <span>After market close (+15m)</span>
                  </label>
                </div>
              )}
            </div>

            <div className="mp-toggle-item">
              <label className="mp-toggle-row">
                <input
                  type="checkbox"
                  checked={state.showDollarPnl}
                  onChange={(e) => update({ showDollarPnl: e.target.checked })}
                />
                <span className="mp-toggle-copy">
                  <span>Raw dollar P&amp;L and Tilt Tax</span>
                  <span className="mp-toggle-hint">Off by default. Exposes realized dollar gains/losses on your profile.</span>
                </span>
              </label>
              {state.showDollarPnl && (
                <p className="mp-note mp-note-amber">
                  Dollar P&amp;L will be visible to anyone who can view your profile. Account size and share counts remain hidden.
                </p>
              )}
            </div>

            <div className="mp-toggle-item">
              <label className="mp-toggle-row">
                <input
                  type="checkbox"
                  checked={state.showBrokerVerified}
                  onChange={(e) => update({ showBrokerVerified: e.target.checked })}
                />
                <span className="mp-toggle-copy">
                  <span>Show broker-synced badge</span>
                  <span className="mp-toggle-hint">
                    Server-derived from active broker connection and synced fills. Current: {verifiedPreview}.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>

        <div className="mp-band">
          <div className="mp-locked-row">
            <span>Account size, share quantities &amp; live open positions</span>
            <span className="mp-locked-label">Always private</span>
          </div>
        </div>

        {(onSave || savedMessage || error) && (
          <div className="mp-band">
            <div className="mp-actions">
              {onSave && (
                <button type="submit" className="mp-btn mp-btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save privacy settings'}
                </button>
              )}
              {savedMessage && <span className="mp-note mp-note-green">{savedMessage}</span>}
              {error && <span className="mp-note mp-note-red" role="alert">{error}</span>}
            </div>
          </div>
        )}
      </form>
    </section>
  )
}
