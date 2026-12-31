import type { ProductCategory, ProductDef, SupplierDef, SupplierId } from './types';

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  fruit: 'Fruit',
  vegetables: 'Vegetables',
  staples: 'Rice & Staples',
  oil: 'Cooking Oil',
  snacks: 'Snacks',
  drinks: 'Drinks',
  ice_cream: 'Ice Cream',
  household: 'Household',
};

export const CATEGORY_ORDER: ProductCategory[] = [
  'fruit',
  'vegetables',
  'staples',
  'oil',
  'snacks',
  'drinks',
  'ice_cream',
  'household',
];

export const SUPPLIERS: Record<SupplierId, SupplierDef> = {
  pasar: {
    id: 'pasar',
    name: 'Local Market',
    subtitle: 'Pasar Pagi Riverside',
    tripMinutes: 15,
    description: 'Nearby morning market. Small quantities, medium prices, broad everyday selection.',
  },
  wholesaler: {
    id: 'wholesaler',
    name: 'City Wholesaler',
    subtitle: 'Grosir Kota',
    tripMinutes: 25,
    description: 'Packaged goods in cartons at the lowest price per unit. Longer motorbike trip.',
  },
  farmer: {
    id: 'farmer',
    name: 'Local Farmer',
    subtitle: 'Kebun Pak Hasan',
    tripMinutes: 23, // Reference ride minutes at stock motorbike top speed
    description: 'Fresh fruit, vegetables, and milled rice directly from the farm. Longest shelf life.',
  },
};

export const SUPPLIER_LIST: SupplierDef[] = [
  SUPPLIERS.pasar,
  SUPPLIERS.farmer,
  SUPPLIERS.wholesaler,
];

export const PRODUCTS: ProductDef[] = [
  // Fruit
  {
    id: 'pisang',
    name: 'Banana',
    localName: 'Pisang',
    category: 'fruit',
    unit: 'bunch',
    sellPrice: 12000,
    slots: 1,
    shelfLifeDays: 2,
    needsCold: false,
    lowStockThreshold: 4,
    suppliers: {
      pasar: { price: 8500, packSize: 1 },
      farmer: { price: 7000, packSize: 1, shelfLifeBonusDays: 2 },
    },
    color: '#d9a426',
  },
  {
    id: 'jeruk',
    name: 'Mandarin Orange',
    localName: 'Jeruk',
    category: 'fruit',
    unit: 'kg',
    sellPrice: 18000,
    slots: 1,
    shelfLifeDays: 3,
    needsCold: false,
    lowStockThreshold: 3,
    suppliers: {
      pasar: { price: 13500, packSize: 1 },
      farmer: { price: 11500, packSize: 1, shelfLifeBonusDays: 2 },
    },
    color: '#dc7626',
  },
  // Vegetables
  {
    id: 'kangkung',
    name: 'Water Spinach',
    localName: 'Kangkung',
    category: 'vegetables',
    unit: 'bundle',
    sellPrice: 5000,
    slots: 1,
    shelfLifeDays: 1,
    needsCold: false,
    lowStockThreshold: 5,
    suppliers: {
      pasar: { price: 3200, packSize: 1 },
      farmer: { price: 2400, packSize: 1, shelfLifeBonusDays: 1 },
    },
    color: '#3a7d44',
  },
  {
    id: 'cabai',
    name: 'Red Chili',
    localName: 'Cabai Merah',
    category: 'vegetables',
    unit: 'pack',
    sellPrice: 10000,
    slots: 1,
    shelfLifeDays: 2,
    needsCold: false,
    lowStockThreshold: 4,
    suppliers: {
      pasar: { price: 7200, packSize: 1 },
      farmer: { price: 5800, packSize: 1, shelfLifeBonusDays: 2 },
    },
    color: '#b9382c',
  },
  // Rice & Staples
  {
    id: 'beras',
    name: 'Jasmine Rice',
    localName: 'Beras 2kg',
    category: 'staples',
    unit: 'bag',
    sellPrice: 30000,
    slots: 2,
    shelfLifeDays: 30,
    needsCold: false,
    lowStockThreshold: 3,
    suppliers: {
      pasar: { price: 24500, packSize: 1 },
      farmer: { price: 21500, packSize: 1, shelfLifeBonusDays: 15 },
      wholesaler: { price: 22500, packSize: 4 },
    },
    color: '#e6dcc8',
  },
  {
    id: 'mie',
    name: 'Instant Noodles',
    localName: 'Mie Goreng',
    category: 'staples',
    unit: 'pack',
    sellPrice: 4000,
    slots: 1,
    shelfLifeDays: null,
    needsCold: false,
    lowStockThreshold: 8,
    suppliers: {
      pasar: { price: 3200, packSize: 1 },
      wholesaler: { price: 2700, packSize: 10 },
    },
    color: '#cf5c2c',
  },
  {
    id: 'telur',
    name: 'Fresh Eggs',
    localName: 'Telur 10pc',
    category: 'staples',
    unit: 'tray',
    sellPrice: 24000,
    slots: 2,
    shelfLifeDays: 4,
    needsCold: false,
    lowStockThreshold: 3,
    suppliers: {
      pasar: { price: 19000, packSize: 1 },
      farmer: { price: 16500, packSize: 1, shelfLifeBonusDays: 3 },
    },
    color: '#cbb292',
  },
  // Cooking Oil
  {
    id: 'minyak',
    name: 'Cooking Oil',
    localName: 'Minyak 1L',
    category: 'oil',
    unit: 'pouch',
    sellPrice: 20000,
    slots: 2,
    shelfLifeDays: null,
    needsCold: false,
    lowStockThreshold: 4,
    suppliers: {
      pasar: { price: 16500, packSize: 1 },
      wholesaler: { price: 14500, packSize: 6 },
    },
    color: '#d49d2a',
  },
  // Snacks
  {
    id: 'kerupuk',
    name: 'Prawn Crackers',
    localName: 'Kerupuk',
    category: 'snacks',
    unit: 'bag',
    sellPrice: 8000,
    slots: 1,
    shelfLifeDays: 10,
    needsCold: false,
    lowStockThreshold: 5,
    suppliers: {
      pasar: { price: 5800, packSize: 1 },
      wholesaler: { price: 4600, packSize: 6 },
    },
    color: '#e0c097',
  },
  {
    id: 'biskuit',
    name: 'Coconut Biscuits',
    localName: 'Biskuit Kelapa',
    category: 'snacks',
    unit: 'pack',
    sellPrice: 9000,
    slots: 1,
    shelfLifeDays: null,
    needsCold: false,
    lowStockThreshold: 4,
    suppliers: {
      pasar: { price: 6800, packSize: 1 },
      wholesaler: { price: 5400, packSize: 8 },
    },
    color: '#9c6b3b',
  },
  // Drinks
  {
    id: 'teh_botol',
    name: 'Sweet Iced Tea',
    localName: 'Teh Manis',
    category: 'drinks',
    unit: 'bottle',
    sellPrice: 6000,
    slots: 1,
    shelfLifeDays: null,
    needsCold: false,
    lowStockThreshold: 6,
    suppliers: {
      pasar: { price: 4500, packSize: 1 },
      wholesaler: { price: 3600, packSize: 12 },
    },
    color: '#7a3f1f',
  },
  {
    id: 'air_mineral',
    name: 'Mineral Water',
    localName: 'Air Mineral',
    category: 'drinks',
    unit: 'bottle',
    sellPrice: 4000,
    slots: 1,
    shelfLifeDays: null,
    needsCold: false,
    lowStockThreshold: 8,
    suppliers: {
      pasar: { price: 2800, packSize: 1 },
      wholesaler: { price: 2100, packSize: 12 },
    },
    color: '#3e8e9c',
  },
  // Ice Cream (cold storage!)
  {
    id: 'es_kelapa',
    name: 'Coconut Ice Pop',
    localName: 'Es Kelapa',
    category: 'ice_cream',
    unit: 'stick',
    sellPrice: 7000,
    slots: 1,
    shelfLifeDays: 6,
    needsCold: true,
    lowStockThreshold: 4,
    suppliers: {
      pasar: { price: 4800, packSize: 1 },
      wholesaler: { price: 3800, packSize: 8 },
    },
    color: '#74b7b8',
  },
  {
    id: 'es_coklat',
    name: 'Chocolate Cup',
    localName: 'Es Coklat',
    category: 'ice_cream',
    unit: 'cup',
    sellPrice: 10000,
    slots: 1,
    shelfLifeDays: 6,
    needsCold: true,
    lowStockThreshold: 3,
    suppliers: {
      pasar: { price: 7000, packSize: 1 },
      wholesaler: { price: 5600, packSize: 6 },
    },
    color: '#5a3a29',
  },
  // Household
  {
    id: 'sabun',
    name: 'Bath Soap',
    localName: 'Sabun Mandi',
    category: 'household',
    unit: 'bar',
    sellPrice: 6000,
    slots: 1,
    shelfLifeDays: null,
    needsCold: false,
    lowStockThreshold: 4,
    suppliers: {
      pasar: { price: 4400, packSize: 1 },
      wholesaler: { price: 3400, packSize: 10 },
    },
    color: '#5b8a72',
  },
  {
    id: 'detergen',
    name: 'Laundry Soap',
    localName: 'Detergen',
    category: 'household',
    unit: 'pouch',
    sellPrice: 12000,
    slots: 1,
    shelfLifeDays: null,
    needsCold: false,
    lowStockThreshold: 3,
    suppliers: {
      pasar: { price: 9200, packSize: 1 },
      wholesaler: { price: 7400, packSize: 6 },
    },
    color: '#3c6e91',
  },
];

export const PRODUCT_MAP: Record<string, ProductDef> = Object.fromEntries(
  PRODUCTS.map((p) => [p.id, p])
);

export const STARTING_CASH = 350000;
export const STARTING_REPUTATION = 42;
export const DEFAULT_WAREHOUSE_FREEZER_CAP = 20; // slots
export const DEFAULT_BOAT_CARGO_CAP = 64; // slots
export const DEFAULT_BOAT_COOLER_CAP = 12; // slots
export const DEFAULT_START_DAY = 1; // Monday
export const DEFAULT_START_MINUTE = 360; // 06:00
