'use client'

import { useState } from 'react'
import { AlertCircle, CheckCircle2, KeyRound, Loader2, Mail, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  ACTIVE_SCHOOL_DISTRICTS,
  isSchoolDistrictId,
  type SchoolDistrictId,
} from '@/lib/school-districts'
import { NavDisplaySettings } from './nav-display-settings'
import { AMBER_CTA } from '@/components/record/accent'

interface SettingsFormProps {
  email: string
  initialPreferredDistrictId: SchoolDistrictId | null
  digestSubscription: { district_id: SchoolDistrictId | null; active: boolean } | null
  digestError: boolean
  reason?: string
  redirectTo: string
}

export function SettingsForm({
  email,
  initialPreferredDistrictId,
  digestSubscription,
  digestError,
  reason,
  redirectTo,
}: SettingsFormProps) {
  const [preferredDistrictId, setPreferredDistrictId] = useState<SchoolDistrictId | ''>(
    initialPreferredDistrictId ?? ''
  )
  const [digestDistrictId, setDigestDistrictId] = useState<SchoolDistrictId | 'preferred'>(
    digestSubscription?.district_id ?? 'preferred'
  )
  const [isSavingDigest, setIsSavingDigest] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isResettingPassword, setIsResettingPassword] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const needsCounty = reason === 'choose-county' || !initialPreferredDistrictId

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setMessage(null)
    setError(null)

    if (!isSchoolDistrictId(preferredDistrictId)) {
      setError('Choose a county before saving.')
      return
    }

    setIsSaving(true)

    try {
      const response = await fetch('/api/account/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredDistrictId }),
      })
      const data = await response.json()

      if (!response.ok) {
        setError(data.error ?? 'Failed to save settings.')
        return
      }

      setMessage('Preferred county saved.')
      if (needsCounty) {
        window.setTimeout(() => {
          window.location.assign(redirectTo || '/meetings')
        }, 650)
      }
    } catch {
      setError('An unexpected error occurred while saving settings.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDigestSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setMessage(null)
    setError(null)
    setIsSavingDigest(true)

    try {
      const response = await fetch('/api/account/digest', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ districtId: digestDistrictId === 'preferred' ? null : digestDistrictId }),
      })
      const data = await response.json()
      if (!response.ok) {
        setError(data.error ?? 'Failed to save digest preference.')
        return
      }
      setMessage('Weekly digest county saved.')
    } catch {
      setError('An unexpected error occurred while saving the digest preference.')
    } finally {
      setIsSavingDigest(false)
    }
  }

  const handlePasswordReset = async () => {
    setMessage(null)
    setError(null)
    setIsResettingPassword(true)

    try {
      const response = await fetch('/api/account/password-reset', {
        method: 'POST',
      })
      const data = await response.json()

      if (!response.ok) {
        setError(data.error ?? 'Failed to send password reset email.')
        return
      }

      setMessage('Password reset email sent.')
    } catch {
      setError('An unexpected error occurred while sending the reset email.')
    } finally {
      setIsResettingPassword(false)
    }
  }

  return (
    <div className="space-y-6">
      {needsCounty && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 p-4 text-sm text-foreground">
          Choose a county to finish setting up your account.
        </div>
      )}

      {message && (
        <div className="flex items-start gap-2 rounded-lg border border-green-500/25 bg-green-500/10 p-4 text-sm text-green-700 dark:text-green-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <NavDisplaySettings />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Mail className="h-5 w-5 text-primary" />
            Account
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="accountEmail">Email</Label>
            <Input id="accountEmail" value={email} readOnly />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={handlePasswordReset}
            disabled={isResettingPassword}
          >
            {isResettingPassword ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="mr-2 h-4 w-4" />
            )}
            Send password reset email
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <MapPin className="h-5 w-5 text-primary" />
            County
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="preferredDistrict">Preferred county</Label>
              <Select
                value={preferredDistrictId}
                onValueChange={(value) => {
                  if (isSchoolDistrictId(value)) {
                    setPreferredDistrictId(value)
                  }
                }}
                disabled={isSaving}
              >
                <SelectTrigger id="preferredDistrict">
                  <SelectValue placeholder="Choose your county" />
                </SelectTrigger>
                <SelectContent>
                  {ACTIVE_SCHOOL_DISTRICTS.map((district) => (
                    <SelectItem key={district.id} value={district.id}>
                      {district.schoolSystemLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground">
                Your starting county for browsing and email preferences. You can change the county on any browsing page.
              </p>
            </div>
            <Button type="submit" disabled={isSaving} className={AMBER_CTA}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save county
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Mail className="h-5 w-5 text-primary" />
            Weekly digest
          </CardTitle>
        </CardHeader>
        <CardContent>
          {digestError ? (
            <p className="text-sm text-destructive">Unable to load your digest preference.</p>
          ) : digestSubscription ? (
            <form onSubmit={handleDigestSave} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="digestDistrict">Digest county</Label>
                <Select
                  value={digestDistrictId}
                  onValueChange={(value) => {
                    if (value === 'preferred' || isSchoolDistrictId(value)) setDigestDistrictId(value)
                  }}
                  disabled={isSavingDigest}
                >
                  <SelectTrigger id="digestDistrict">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="preferred">Use preferred county</SelectItem>
                    {ACTIVE_SCHOOL_DISTRICTS.map((district) => (
                      <SelectItem key={district.id} value={district.id}>{district.schoolSystemLabel}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-sm text-muted-foreground">
                  Choose which county&apos;s meetings appear in your weekly email.
                  {!digestSubscription.active && ' Your digest is currently unsubscribed.'}
                </p>
              </div>
              <Button type="submit" disabled={isSavingDigest} className={AMBER_CTA}>
                {isSavingDigest && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save digest county
              </Button>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">No weekly digest subscription is linked to your account.</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
