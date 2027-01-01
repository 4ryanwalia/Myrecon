'use strict';
/* Case files about health, sex, children or violence. The breach archive has a sensitive flag from
 * Have I Been Pwned; case files have none, so the list is kept here by hand after reading each file.
 * A listed page gets the quiet design: no jokes, no Pip, no email check, no ad space. */
module.exports = new Map(Object.entries({
  '23andme-2023': 'genetic matches and ethnicity, sorted into lists that targeted ethnic groups',
  'aiims-delhi-2022': 'a public hospital and its patients',
  'anthem-2015': 'health insurance members',
  'ascension-healthcare-2024': 'hospital treatment and clinical notes',
  'ashley-madison-2015': 'sexual preferences, blackmail, and suicides linked to the leak',
  'change-healthcare-2024': 'diagnoses, treatment and medical claims',
  'irhythm-2026': 'heart monitor patients',
  'medibank-2022': 'claims about abortion, HIV, rehabilitation and mental health, published by the attackers',
  'opm-2015': 'mental health and drug use disclosed on clearance forms',
  'powerschool-2024': 'school children, with medical alerts and guardian records',
  'singhealth-2018': 'hospital patients and their medicines',
  'sony-pictures-2014': 'staff medical records, and threats of violence against cinemas',
  'star-health-2024': 'medical reports of insured people',
  'talktalk-2015': 'blackmail with a sexual threat about a small child',
  'vtech-2015': 'names, photos and chats of children',
  'wannacry-2017': 'hospitals that could not treat patients',
}));
