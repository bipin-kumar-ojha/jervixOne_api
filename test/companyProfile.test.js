import test from "node:test";
import assert from "node:assert/strict";
import Organization from "../src/models/organization.model.js";
import { Location } from "../src/models/location.model.js";
import { PERMISSIONS } from "../src/constants/permissions.js";
import { getAllPermissions } from "../src/controllers/permission.controller.js";
import { GST_PATTERN, PAN_PATTERN, isIanaTimezone } from "../src/utils/companyProfile.util.js";

test("company profile permission registry exposes all profile and location permissions", async () => {
  let response;
  await getAllPermissions({}, { json(value) { response=value; return value; } });
  const expected=Object.entries(PERMISSIONS).filter(([key])=>key.startsWith("COMPANY_PROFILE_")||key.startsWith("LOCATIONS_"));
  assert.equal(expected.length,9);
  for(const [key,value] of expected) assert.equal(response.data[key],value);
  assert.equal(response.modules.find((x)=>x.key==="companyProfile").permissions.length,5);
  assert.equal(response.modules.find((x)=>x.key==="locations").permissions.length,4);
});
test("organization schema protects constrained company-profile fields", async () => {
  const org=new Organization({name:"J",orgCode:"TEST-PROFILE",companySize:"invalid",foundedYear:1700,primaryColor:"blue"});
  const errors=org.validateSync().errors;
  assert.ok(errors.name); assert.ok(errors.companySize); assert.ok(errors.foundedYear); assert.ok(errors.primaryColor);
});
test("location schema declares tenant-safe indexes and validates coordinates", () => {
  const indexes=Location.schema.indexes();
  assert.ok(indexes.some(([keys,options])=>keys.organizationId===1&&keys.code===1&&options.unique));
  const location=new Location({organizationId:"507f1f77bcf86cd799439011",name:"HQ",code:"HQ",addressLine1:"Street",city:"Bengaluru",state:"Karnataka",postalCode:"560001",country:"India",timezone:"Asia/Kolkata",latitude:91});
  assert.ok(location.validateSync().errors.latitude);
});
test("GST, PAN, and IANA timezone validation accepts canonical values",()=>{
  assert.match("29AACCJ1234F1Z5",GST_PATTERN);
  assert.match("AACCJ1234F",PAN_PATTERN);
  assert.equal(isIanaTimezone("Asia/Kolkata"),true);
  assert.equal(isIanaTimezone("Not/AZone"),false);
});
