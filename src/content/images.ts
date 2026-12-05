import type { PropertyImage } from '@/lib/properties/types'

/**
 * Site photography registry.
 *
 * Every image below is currently a licensed PLACEHOLDER (Unsplash License —
 * credits in public/images/placeholder/credits.json). None of them depicts a
 * Weston International Realty listing or transaction. Replace them with
 * approved brokerage photography before launch: add the new file under
 * /public/images, then update the matching entry here (src, alt, width, height).
 */
export type SiteImage = PropertyImage & {
  /** Attribution shown with the photo when its license requires one. */
  credit?: ImageCredit
}

export interface ImageCredit {
  author: string
  license: string
  /** Where the photo (and its license terms) can be found. */
  sourceUrl: string
}

const dir = '/images/placeholder'

/**
 * Area-guide city photographs (public/images/areas, sources in credits.json):
 * supplied by the brokerage, plus one public-domain Wikimedia Commons photo.
 * Any photo whose license requires attribution must carry a `credit`, which
 * the page hero displays.
 */
const areasDir = '/images/areas'

export const images = {
  heroInvestment: {
    src: `${dir}/hero-investment.jpg`,
    alt: 'Low-angle view of a white modern apartment building with stacked, cantilevered balconies against a deep blue sky.',
    width: 2000,
    height: 2500,
  },
  heroResidential: {
    src: `${dir}/hero-residential.jpg`,
    alt: 'White stucco Mediterranean-style house with green-trimmed windows, palm trees and a landscaped front garden.',
    width: 2000,
    height: 2500,
  },
  heroManagement: {
    src: `${dir}/hero-management.jpg`,
    alt: 'Low-rise mid-century apartment building with glass-walled balconies behind a lawn, fountain, hedges and palm trees.',
    width: 2000,
    height: 2500,
  },
  commercialHero: {
    src: `${dir}/commercial-hero.jpg`,
    alt: 'Curved blue glass curtain-wall facade of a modern office building against a pale blue sky.',
    width: 2000,
    height: 1333,
  },
  typeMultifamily: {
    src: `${dir}/type-multifamily.jpg`,
    alt: 'Low-angle view of a contemporary black-and-white apartment building with large windows under a light blue sky.',
    width: 1600,
    height: 1067,
  },
  typeRetail: {
    src: `${dir}/type-retail.jpg`,
    alt: 'Curved white modern retail building on a palm-lined street corner.',
    width: 1600,
    height: 1070,
  },
  typeIndustrial: {
    src: `${dir}/type-industrial.jpg`,
    alt: 'Row of four truck loading dock doors on a cream-colored industrial building.',
    width: 1600,
    height: 1066,
  },
  typeWarehouse: {
    src: `${dir}/type-warehouse.jpg`,
    alt: 'Bright, empty warehouse interior with a polished concrete floor, steel roof structure and yellow-banded columns.',
    width: 1600,
    height: 1067,
  },
  typeOffice: {
    src: `${dir}/type-office.jpg`,
    alt: 'Corner of a white modern office building with tall narrow windows against a clear blue sky.',
    width: 1600,
    height: 1067,
  },
  typeMixedUse: {
    src: `${dir}/type-mixed-use.jpg`,
    alt: 'Five-story brick apartment building with balconies above street-level shops on an urban street, with a cyclist passing.',
    width: 1600,
    height: 2400,
  },
  managementHero: {
    src: `${dir}/management-hero.jpg`,
    alt: 'Low-rise condominium buildings with balconies overlooking a landscaped courtyard and swimming pool on a sunny day.',
    width: 2000,
    height: 1333,
  },
  managementDetail: {
    src: `${dir}/management-detail.jpg`,
    alt: 'Bright, clean residential building corridor with elevators, white walls and pendant lights visible through interior glazing.',
    width: 1600,
    height: 1067,
  },
  managementInterior: {
    src: `${dir}/management-interior.jpg`,
    alt: 'Empty, bright apartment living room with white walls, wood-look flooring and a sliding glass balcony door.',
    width: 1600,
    height: 1067,
  },
  residentialExterior: {
    src: `${dir}/residential-exterior.jpg`,
    alt: 'Large white shingle-style coastal house with a balcony, manicured lawn, hedges and palm trees.',
    width: 1600,
    height: 1067,
  },
  residentialInterior: {
    src: `${dir}/residential-interior.jpg`,
    alt: 'Bright modern living room with a white sofa, armchairs, a glass coffee table and a large landscape painting.',
    width: 1600,
    height: 1067,
  },
  residentialCondo: {
    src: `${dir}/residential-condo.jpg`,
    alt: 'High-rise condominium tower with rows of balconies overlooking the turquoise Atlantic Ocean.',
    width: 1600,
    height: 1200,
  },
  areaMiamiDade: {
    src: `${dir}/area-miami-dade.jpg`,
    alt: 'Aerial view of the Brickell and Downtown Miami skyline along Biscayne Bay.',
    width: 1600,
    height: 1075,
  },
  areaBroward: {
    src: `${dir}/area-broward.jpg`,
    alt: 'Aerial view of the downtown Fort Lauderdale skyline rising above a canal lined with boats, homes and palm trees.',
    width: 1600,
    height: 1069,
  },
  areaPalmBeach: {
    src: `${dir}/area-palm-beach.jpg`,
    alt: 'West Palm Beach waterfront buildings at dusk with a sailboat and lights reflecting on the water.',
    width: 1600,
    height: 1143,
  },
  // City area-guide photos supplied by the brokerage (public/images/areas).
  areaWeston: {
    src: `${areasDir}/weston-florida-palm-lined-shopping-street.webp`,
    alt: 'Palm-lined street with Mediterranean-style shops and flowering planters in Weston, Florida.',
    width: 1600,
    height: 1054,
  },
  areaPlantation: {
    src: `${areasDir}/plantation-florida-aerial-tree-lined-neighborhoods.webp`,
    alt: 'Aerial view of tree-lined residential streets and homes in Plantation, Florida.',
    width: 2048,
    height: 1364,
  },
  areaDavie: {
    src: `${areasDir}/davie-florida-seminole-hard-rock-guitar-hotel.webp`,
    alt: 'The Guitar Hotel at Seminole Hard Rock rising above a lake and greenery near Davie, Florida.',
    width: 1920,
    height: 788,
  },
  areaFortLauderdale: {
    src: `${areasDir}/fort-lauderdale-florida-intracoastal-waterway-aerial.webp`,
    alt: 'Aerial view of the Intracoastal Waterway, waterfront homes, boats and the Fort Lauderdale skyline.',
    width: 2000,
    height: 1125,
  },
  areaHollywood: {
    src: `${areasDir}/hollywood-florida-beach-broadwalk-aerial.webp`,
    alt: 'Aerial view of Hollywood Beach, Florida, with the Broadwalk, palm trees and turquoise ocean.',
    width: 1920,
    height: 1280,
  },
  areaMiami: {
    src: `${areasDir}/miami-florida-waterfront-skyline-dusk.webp`,
    alt: 'Miami waterfront high-rises and a marina reflected in the bay at dusk.',
    width: 1920,
    height: 1080,
  },
  areaWestPalmBeach: {
    src: `${areasDir}/west-palm-beach-florida-downtown-waterfront.jpg`,
    alt: 'Downtown West Palm Beach high-rises and palm-lined waterfront promenade along the Lake Worth Lagoon at golden hour.',
    width: 1200,
    height: 627,
  },
  areaHomestead: {
    src: `${areasDir}/homestead-florida-aerial-residential-community.webp`,
    alt: 'Aerial view of a residential community beside a canal and palm-lined road in Homestead, Florida.',
    width: 1240,
    height: 827,
  },
  // Wikimedia Commons, public domain (public/images/areas/credits.json).
  areaBocaRaton: {
    src: `${areasDir}/boca-raton-florida-downtown-intracoastal-waterway.jpg`,
    alt: 'The Intracoastal Waterway and downtown Boca Raton, seen from the Gumbo Limbo observation tower.',
    width: 2000,
    height: 1333,
    credit: {
      author: "AZ'sReincarnation",
      license: 'Public domain',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:DowntownBocaRaton.JPG',
    },
  },
  areaSuburban: {
    src: `${dir}/area-suburban.jpg`,
    alt: 'Top-down aerial view of Florida homes with pools and private docks surrounding a small lake.',
    width: 1600,
    height: 1199,
  },
  areaAerial: {
    src: `${dir}/area-aerial.jpg`,
    alt: 'Aerial view of the Miami Beach coastline with high-rise buildings, white sand and turquoise water.',
    width: 1600,
    height: 1067,
  },
  aboutArchitecture: {
    src: `${dir}/about-architecture.jpg`,
    alt: 'Abstract view of curved white tiled architecture with a column against a pale sky.',
    width: 1600,
    height: 1067,
  },
  aboutOffice: {
    src: `${dir}/about-office.jpg`,
    alt: 'Empty modern office meeting area with a wooden table, pink chairs and floor-to-ceiling windows.',
    width: 1600,
    height: 1068,
  },
  ctaArchitecture: {
    src: `${dir}/cta-architecture.jpg`,
    alt: 'Brickell, Miami high-rise towers at dusk under a purple sky, reflected in calm water.',
    width: 2000,
    height: 1323,
  },
  sampleMultifamily1: {
    src: `${dir}/sample-multifamily-1.jpg`,
    alt: 'Modern low-rise apartment building with glass balconies, white siding and a brick base.',
    width: 1600,
    height: 1067,
  },
  sampleMultifamily2: {
    src: `${dir}/sample-multifamily-2.jpg`,
    alt: 'Mid-rise beige apartment building with wide balconies behind palm trees and a parked car.',
    width: 1600,
    height: 1415,
  },
  sampleMultifamily3: {
    src: `${dir}/sample-multifamily-3.jpg`,
    alt: 'Two-story garden-style apartment building with white railings, blue doors, hedges and small palm trees.',
    width: 1600,
    height: 1067,
  },
  sampleRetail1: {
    src: `${dir}/sample-retail-1.jpg`,
    alt: 'Palm-lined street of two-story storefronts with outdoor restaurant seating and people dining.',
    width: 1600,
    height: 1061,
  },
  sampleIndustrial1: {
    src: `${dir}/sample-industrial-1.jpg`,
    alt: 'Beige concrete-block warehouse building with two loading dock doors and an empty parking lot.',
    width: 1600,
    height: 1280,
  },
  sampleOffice1: {
    src: `${dir}/sample-office-1.jpg`,
    alt: 'Upper corner of a low-rise beige office building with dark ribbon windows under an overcast sky.',
    width: 1600,
    height: 1067,
  },
  sampleMixedUse1: {
    src: `${dir}/sample-mixed-use-1.jpg`,
    alt: 'Weathered pink three-story corner building with a ground-floor storefront and a palmetto tree at a street crossing.',
    width: 1600,
    height: 2500,
  },
  sampleHome1: {
    src: `${dir}/sample-home-1.jpg`,
    alt: 'Grey house with a stone chimney, front porch and palm trees.',
    width: 1600,
    height: 1067,
  },
  sampleHome2: {
    src: `${dir}/sample-home-2.jpg`,
    alt: 'Two-story white board-and-batten house with a covered porch and a three-car garage.',
    width: 1600,
    height: 1280,
  },
  sampleHome3: {
    src: `${dir}/sample-home-3.jpg`,
    alt: 'White two-story house with wraparound porches behind a brick path, fountain and lush tropical garden.',
    width: 1600,
    height: 1179,
  },
  sampleCondo1: {
    src: `${dir}/sample-condo-1.jpg`,
    alt: 'Low-angle view of white high-rise condominium towers behind tall coconut palms.',
    width: 1600,
    height: 1067,
  },
  sampleInterior1: {
    src: `${dir}/sample-interior-1.jpg`,
    alt: 'Bright modern kitchen with white cabinets, stainless steel appliances, a white island and black pendant lights.',
    width: 1600,
    height: 1063,
  },
  sampleInterior2: {
    src: `${dir}/sample-interior-2.jpg`,
    alt: 'Bright white bedroom with a white bed, corner windows and a framed owl print on the wall.',
    width: 1600,
    height: 1067,
  },
} as const satisfies Record<string, SiteImage>

export type SiteImageKey = keyof typeof images
