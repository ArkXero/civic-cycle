'use client'

import { MapPin } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ACTIVE_SCHOOL_DISTRICTS, isSchoolDistrictId, type SchoolDistrictId } from '@/lib/school-districts'

export function ViewingDistrict({ districtId, basePath }: { districtId: SchoolDistrictId; basePath?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const changeDistrict = (value: string) => {
    if (!isSchoolDistrictId(value)) return
    const params = new URLSearchParams(searchParams.toString())
    params.set('districtId', value)
    params.delete('body')
    params.delete('page')
    router.push(`${basePath ?? pathname}?${params.toString()}`)
  }

  return (
    <Select value={districtId} onValueChange={changeDistrict}>
      <SelectTrigger aria-label="Viewing district" className="bg-card text-muted-foreground shadow-none">
        <MapPin className="h-4 w-4 text-primary" />
        <span>Viewing <SelectValue /></span>
      </SelectTrigger>
      <SelectContent>
        {ACTIVE_SCHOOL_DISTRICTS.map((district) => (
          <SelectItem key={district.id} value={district.id}>{district.uiLabel}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
