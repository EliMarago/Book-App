export type BookshelfHoliday = 'auto' | 'none' | 'cozy' | 'summer' | 'christmas' | 'halloween' | 'easter' | 'autumn';
export type ShelfWoodType = 'walnut' | 'oak' | 'cherry' | 'white' | 'ebony';
export type ShelfWallBackground = 'clean' | 'brick' | 'boiserie' | 'cream-boiserie' | 'botanical' | 'plaster';
export type LightsSetting = 'auto' | 'always' | 'off';
export type LightsStyle = 'multicolor' | 'warm';

export interface BookshelfCustomization {
  wood: ShelfWoodType;
  background: ShelfWallBackground;
  holiday: BookshelfHoliday;
  showDecorations: boolean;
  lights: LightsSetting;
  lightsStyle: LightsStyle;
  showShelfLabels: boolean;
  showFiveStarBadge: boolean;
}

export const DEFAULT_BOOKSHELF_CUSTOMIZATION: BookshelfCustomization = {
  wood: 'walnut',
  background: 'boiserie',
  holiday: 'christmas',
  showDecorations: true,
  lights: 'always',
  lightsStyle: 'multicolor',
  showShelfLabels: false,
  showFiveStarBadge: true,
};
