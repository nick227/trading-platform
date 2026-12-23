import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  getMemberProfile,
  getMemberRecaps,
  followMemberProfile,
  unfollowMemberProfile,
} from '../api/memberProfilesClient.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { MemberProfileCard } from '../v2/components/MemberProfileCard.jsx'

export function MemberProfilePage() {
  const { handle = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useShellAuth()
  usePageTitle(handle ? `@${handle}` : 'Member profile')

  const [period, setPeriod] = useState('30d')
  const [state, setState] = useState({ key: null, profile: null, recaps: [], notFound: false, error: null })
  const requestKey = handle ? `${handle}:${period}` : null
  const loading = Boolean(requestKey && state.key !== requestKey)
  const { profile, recaps, notFound, error } = loading
    ? { profile: null, recaps: [], notFound: false, error: null }
    : state

  useEffect(() => {
    if (!handle || !requestKey) return undefined
    let active = true
    Promise.all([
      getMemberProfile(handle, period),
      getMemberRecaps(handle).catch(() => ({ enabled: false, items: [] })),
    ])
      .then(([prof, recapRes]) => {
        if (!active) return
        setState({
          key: requestKey,
          profile: prof,
          recaps: Array.isArray(recapRes?.items) ? recapRes.items : [],
          notFound: false,
          error: null,
        })
      })
      .catch((err) => {
        if (!active) return
        setState({
          key: requestKey,
          profile: null,
          recaps: [],
          notFound: err?.status === 404,
          error: err?.status === 404 ? null : (err?.serverMessage ?? 'Could not load this profile right now.'),
        })
      })
    return () => { active = false }
  }, [handle, period, requestKey])

  const handleToggleFollow = async () => {
    if (!profile) return
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`/profiles/${profile.handle}`)}`)
      return
    }
    try {
      const res = profile.isFollowing
        ? await unfollowMemberProfile(profile.handle)
        : await followMemberProfile(profile.handle)
      setState((prev) => (prev.profile ? {
        ...prev,
        profile: {
          ...prev.profile,
          isFollowing: Boolean(res?.following),
          followerCount: res?.followerCount ?? prev.profile.followerCount,
        },
      } : prev))
    } catch (err) {
      setState((prev) => ({ ...prev, error: err?.serverMessage ?? 'Could not update follow status.' }))
    }
  }

  return (
    <PublicLayout>
      <div className="cd-container-640 cd-stack-4" style={{ margin: '0 auto', padding: 'var(--space-8) 0' }}>
        {loading && <p className="cd-muted cd-small">Loading profile…</p>}
        {!loading && notFound && (
          <div className="cd-stack-2">
            <h1 className="cd-section-title">Profile not found</h1>
            <p className="cd-muted cd-small">This trader profile doesn’t exist or is kept private.</p>
          </div>
        )}
        {!loading && error && (
          <p className="cd-field-error" role="alert">{error}</p>
        )}
        {!loading && profile && (
          <MemberProfileCard
            profile={profile}
            privacy={{
              showDollarPnl: profile.capabilities?.showDollarPnl === true,
              showClosedRecaps: profile.capabilities?.showClosedRecaps === true,
              recapDelayMode: profile.capabilities?.recapDelayMode ?? 'next_session',
            }}
            recaps={recaps}
            period={period}
            onPeriodChange={setPeriod}
            onToggleFollow={handleToggleFollow}
            onEdit={() => navigate('/settings/account')}
          />
        )}
      </div>
    </PublicLayout>
  )
}
