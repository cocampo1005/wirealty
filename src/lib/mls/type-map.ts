import type { PropertyCategory, PropertyType } from '@/lib/properties/types'

/**
 * MIAMI (RESO) PropertyType / PropertySubType → the site's property model.
 *
 * Each rule is one row; disabled rows are excluded from every query and the
 * mapper rejects their records. To publish a new category later (e.g.
 * commercial land or hospitality), add a type to the property model and
 * enable or add its rule here.
 *
 * Values verified against the `miamire` Lookup resource (December 2026).
 */

/** How a RESO PropertyType expresses sale vs lease. */
export type IntentRule =
  | 'sale' // always offered for sale
  | 'lease' // always offered for lease/rent
  | 'flagged' // decided per listing by MIAMIRE_ForSaleYN / MIAMIRE_ForLeaseYN

export interface MlsTypeRule {
  id: string
  enabled: boolean
  category: PropertyCategory
  /** Site type, or null for categories the site does not model yet. */
  type: PropertyType | null
  resoPropertyType: string
  resoSubTypes: string[]
  intent: IntentRule
}

export const mlsTypeRules: MlsTypeRule[] = [
  // ---- Residential (sale and rent) -----------------------------------------
  ...(['Residential', 'Residential Lease'] as const).flatMap((resoPropertyType) => {
    const intent: IntentRule = resoPropertyType === 'Residential' ? 'sale' : 'lease'
    const suffix = intent === 'sale' ? 'sale' : 'lease'
    return [
      { id: `sfr-${suffix}`, type: 'single-family', resoSubTypes: ['Single Family Residence'] },
      { id: `condo-${suffix}`, type: 'condo', resoSubTypes: ['Condominium', 'Stock Cooperative'] },
      { id: `townhouse-${suffix}`, type: 'townhouse', resoSubTypes: ['Townhouse', 'Villa'] },
      { id: `apartment-${suffix}`, type: 'apartment', resoSubTypes: ['Apartment', 'Efficiency'] },
      { id: `mobile-${suffix}`, type: null, resoSubTypes: ['Mobile Home'], enabled: false },
      { id: `dock-${suffix}`, type: null, resoSubTypes: ['Dockominium', 'Timeshare', 'Duplex'], enabled: false },
    ].map(
      (rule): MlsTypeRule => ({
        enabled: true,
        category: 'residential',
        resoPropertyType,
        intent,
        ...rule,
        type: rule.type as PropertyType | null,
      }),
    )
  }),

  // ---- Income property: 2–4 unit buildings are multifamily investments -----
  {
    id: 'residential-income',
    enabled: true,
    category: 'commercial',
    type: 'multifamily',
    resoPropertyType: 'Residential Income',
    resoSubTypes: ['Duplex', 'Triplex', 'Quadruplex', 'Multi Family'],
    intent: 'sale',
  },

  // ---- Commercial (sale and/or lease, flagged per listing) -----------------
  ...(
    [
      ['multifamily', 'multifamily', ['Multi Family', 'Income/MultiFamily']],
      ['office', 'office', ['Office']],
      ['retail', 'retail', ['Retail', 'Restaurant/Entertainment']],
      // MIAMI has no warehouse subtype; warehouses are listed as Industrial or Flex Space.
      ['industrial', 'industrial', ['Industrial', 'Flex Space']],
      ['mixed-use', 'mixed-use', ['Mixed Use']],
    ] as const
  ).map(
    ([id, type, resoSubTypes]): MlsTypeRule => ({
      id: `commercial-${id}`,
      enabled: true,
      category: 'commercial',
      type,
      resoPropertyType: 'Commercial Sale',
      resoSubTypes: [...resoSubTypes],
      intent: 'flagged',
    }),
  ),

  // ---- Not yet published (kept so they are easy to enable later) -----------
  {
    id: 'commercial-hospitality',
    enabled: false,
    category: 'commercial',
    type: null,
    resoPropertyType: 'Commercial Sale',
    resoSubTypes: ['Hotel/Motel'],
    intent: 'flagged',
  },
  {
    id: 'commercial-other',
    enabled: false,
    category: 'commercial',
    type: null,
    resoPropertyType: 'Commercial Sale',
    resoSubTypes: ['Commercial', 'Special Purpose', 'Agriculture', 'Lease'],
    intent: 'flagged',
  },
  {
    id: 'commercial-land',
    enabled: false,
    category: 'commercial',
    type: null,
    resoPropertyType: 'Commercial Land',
    resoSubTypes: [],
    intent: 'sale',
  },
  {
    id: 'business-opportunity',
    enabled: false,
    category: 'commercial',
    type: null,
    resoPropertyType: 'Business Opportunity',
    resoSubTypes: [],
    intent: 'sale',
  },
  {
    id: 'land',
    enabled: false,
    category: 'residential',
    type: null,
    resoPropertyType: 'Land/Boat Docks',
    resoSubTypes: [],
    intent: 'sale',
  },
]

/** Site filter types that have no MIAMI equivalent of their own. */
export const filterTypeAliases: Partial<Record<PropertyType, PropertyType>> = {
  warehouse: 'industrial',
}

export const enabledTypeRules = (): MlsTypeRule[] =>
  mlsTypeRules.filter((rule): rule is MlsTypeRule & { type: PropertyType } => rule.enabled && rule.type !== null)

export function findTypeRule(resoPropertyType: unknown, resoSubType: unknown): MlsTypeRule | undefined {
  if (typeof resoPropertyType !== 'string' || typeof resoSubType !== 'string') return undefined
  return enabledTypeRules().find(
    (rule) => rule.resoPropertyType === resoPropertyType && rule.resoSubTypes.includes(resoSubType),
  )
}
