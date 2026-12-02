export type BookshelfHoliday = 'auto' | 'none' | 'christmas' | 'halloween' | 'easter' | 'autumn';
export type ShelfWoodType = 'walnut' | 'oak' | 'cherry' | 'white' | 'ebony';
export type ShelfWallBackground = 'clean' | 'brick' | 'boiserie' | 'plaster';
export type LightsSetting = 'auto' | 'always' | 'off';

export interface BookshelfCustomization {
  wood: ShelfWoodType;
  background: ShelfWallBackground;
  holiday: BookshelfHoliday;
  showDecorations: boolean;
  lights: LightsSetting;
  showShelfLabels: boolean;
}

export const DEFAULT_BOOKSHELF_CUSTOMIZATION: BookshelfCustomization = {
  wood: 'walnut',
  background: 'boiserie',
  holiday: 'christmas',
  showDecorations: true,
  lights: 'always',
  showShelfLabels: false,
};
