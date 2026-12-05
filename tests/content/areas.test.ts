import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { areas, cities, citiesInCounty, counties, getArea } from '@/content/communities'
import { buildSearchQuery } from '@/lib/mls/query'

describe('map cities and area guides', () => {
  it('gives every county at least one city', () => {
    for (const county of counties) expect(citiesInCounty(county.slug).length).toBeGreaterThan(0)
  })

  it('links every map city to an area guide and an MLS city filter', () => {
    for (const city of cities) {
      expect(getArea(city.slug)).toBe(city)
      expect(counties.some((county) => county.slug === city.countySlug)).toBe(true)
      expect(buildSearchQuery({ location: city.slug }).filter).toContain(`City eq '${city.name}'`)
    }
  })

  it('includes the newly interactive markets', () => {
    expect(cities.map((city) => city.slug)).toEqual(expect.arrayContaining(['west-palm-beach', 'boca-raton', 'homestead']))
  })

  it('gives every city its own photograph, present on disk', () => {
    expect(new Set(cities.map((city) => city.image.src)).size).toBe(cities.length)
    for (const city of cities) {
      expect(existsSync(join(process.cwd(), 'public', city.image.src))).toBe(true)
      expect(city.image.alt.length).toBeGreaterThan(20)
    }
  })

  it('keeps area slugs unique', () => {
    expect(new Set(areas.map((area) => area.slug)).size).toBe(areas.length)
  })
})
