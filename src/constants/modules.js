/**
 * Module Constants
 * Note: Modules, plan mappings, and organization overrides are fully dynamic in MongoDB.
 */

export const MODULE_STATUS = Object.freeze({
  ACTIVE: "active",
  INACTIVE: "inactive",
  COMING_SOON: "coming_soon",
  DEPRECATED: "deprecated",
});

export const MODULE_PLACEMENTS = Object.freeze({
  SIDEBAR: "sidebar",
  WORKSPACE: "workspace",
  SETTINGS: "settings",
});

export const MODULE_PLACEMENT_LIST = Object.freeze(["sidebar", "workspace", "settings"]);
