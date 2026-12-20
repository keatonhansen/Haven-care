// Blank printable forms staff can open, print, or download. Files live on the Hercules CDN.

export type LibraryForm = {
  title: string;
  description: string;
  url: string;
  format: "pdf" | "word" | "excel";
  /** Official Utah state (DHHS) form or rule, shown with a badge */
  state?: boolean;
};

export type FormCategory = { name: string; forms: LibraryForm[] };

const cdn = (id: string) => `https://hercules-cdn.com/${id}`;

export const FORM_LIBRARY: FormCategory[] = [
  {
    name: "Utah Regulations & Guidelines",
    forms: [
      { title: "R432-270 Assisted Living Facilities Rule", description: "Utah licensing and operating standards for assisted living", url: cdn("file_miBy215UTaosH6TbAt3s914U"), format: "pdf", state: true },
      { title: "Assisted Living Nursing Guidelines", description: "Policies for insulin, catheters, wound care, feeding tubes, injections and side rails", url: cdn("file_rt85EKdtO5MxTQbSbm4Rlxja"), format: "pdf", state: true },
    ],
  },
  {
    name: "Resident Assessment & Care Planning",
    forms: [
      { title: "AL Type I & II Resident Assessment", description: "Medications, body systems, memory, pain, ADLs, activities and Type I/II criteria, signed by an RN", url: cdn("file_CfZ8oxCy9CqCxXcXWVWFuLAZ"), format: "pdf", state: true },
      { title: "Assisted Living Service Plan", description: "Services, who provides them, how often, changes and reviews", url: cdn("file_i9XFJbJHaTKl8mwS21fMqMjl"), format: "pdf", state: true },
      { title: "Order for Life Sustaining Treatment (OLST)", description: "CPR, medical interventions, artificial nutrition and advance directive", url: cdn("file_ro9xXStbxUTOlSaD5nCBatcU"), format: "pdf", state: true },
      { title: "Negotiated Risk Contract", description: "Responsible party accepts specific risks the resident chooses to continue", url: cdn("file_Pwh17VaxQJiv14hcboZoeAkw"), format: "pdf", state: true },
      { title: "Hospice Resident Evacuation Plan", description: "Example form for hospice residents unable to evacuate on their own", url: cdn("file_jTnsS9j18Q8cfIkX2kTvlo8w"), format: "pdf", state: true },
    ],
  },
  {
    name: "State Training Records",
    forms: [
      { title: "Orientation Training Record", description: "Date, training activity, employee and supervisor signatures", url: cdn("file_KCTFAcS7QBvZ3sKlSNue1L9h"), format: "pdf", state: true },
      { title: "In-service Training Record", description: "Ongoing in-service log with employee and supervisor signatures", url: cdn("file_EMSGMFAXu4zT6H5N2ircgVg8"), format: "pdf", state: true },
      { title: "Competency Training Record", description: "Competency sign-off log for each employee", url: cdn("file_xiThOeyb3HwmWRP4fR1EjS4C"), format: "pdf", state: true },
      { title: "Core Competency Curriculum Cover Sheet", description: "Required with curriculum submissions under R432-270", url: cdn("file_gZmnSXLZnoH0pWzAkZsJA5tM"), format: "pdf", state: true },
      { title: "Core Competency Examples", description: "What each of the 12 core competencies should cover", url: cdn("file_njXod94ichLMQIAwT0i8DtPq"), format: "pdf", state: true },
      { title: "Employee Health Evaluation", description: "Allergies, immunizations, TB history and fitness-for-duty statement", url: cdn("file_mU0q5spQ80j2JFSkt0Uh6FWU"), format: "pdf", state: true },
    ],
  },
  {
    name: "Incidents & Reporting",
    forms: [
      { title: "Incident / Accident Report", description: "Falls, injuries, vitals, body diagram and notifications", url: cdn("file_ulvcFbZdeNdlF3ZpzOjxOzUS"), format: "pdf" },
      { title: "Medication Error Report", description: "Document any medication error and follow-up", url: cdn("file_PwP2fJKABtPV1gDsxPB7Cd1J"), format: "pdf" },
      { title: "Significant Change Log", description: "Track changes in a resident's condition", url: cdn("file_m8A65Aud4BDbZBrOWkvcuEr6"), format: "pdf" },
      { title: "Resident Record of Death", description: "Required record when a resident passes", url: cdn("file_DuS5tlXMDAaD7FafKxnZr7au"), format: "pdf" },
    ],
  },
  {
    name: "Shift Reports & Counts",
    forms: [
      { title: "AL Med Tech 24hr Shift Report", description: "Med tech shift-to-shift report", url: cdn("file_6aSX2062ppPdnNIhVHBVW08I"), format: "pdf" },
      { title: "CNA 24hr Shift Report", description: "CNA shift-to-shift report", url: cdn("file_vaZu9lXqvumdsF18C7NxWAnB"), format: "pdf" },
      { title: "Resident Report Sheet", description: "Quick reference sheet for each resident", url: cdn("file_7BR2yb46eVwt0a0R7OvzibLD"), format: "pdf" },
      { title: "Narcotic Count Record", description: "Controlled substance count log", url: cdn("file_IzsmI6lTWsKVvxqyBqeg3rEx"), format: "pdf" },
    ],
  },
  {
    name: "Resident Records",
    forms: [
      { title: "Move-In Checklist (Nursing)", description: "Assessment, chart, pharmacy and med tech lists", url: cdn("file_CyRp7s7lNgsDZhWImn3TLxOF"), format: "pdf" },
      { title: "Resident Admission Sheet", description: "Admission details for a new resident", url: cdn("file_Kpc6n9Dj5OUWyVbQp24C7pYV"), format: "pdf" },
      { title: "Resident Discharge Sheet", description: "Details when a resident moves out", url: cdn("file_BXufEwleoaEIFxXqTn0zDUOC"), format: "pdf" },
      { title: "Medication Instruction Release Form", description: "Release of medication instructions", url: cdn("file_XXtEYNJjIT0EYpKj1Fbk3ese"), format: "pdf" },
      { title: "Medical Cannabis Letter", description: "Editable letter for medical cannabis use", url: cdn("file_2xAtxSSbSz8zNJOEBkO6c8CK"), format: "word" },
    ],
  },
  {
    name: "Clinical References",
    forms: [
      { title: "Medications: Do Not Crush", description: "List of medications that must not be crushed", url: cdn("file_OBP8KQb5gEbaWKkjC0Uq49mm"), format: "pdf" },
      { title: "Med Tech Instructions for Wound Care", description: "Wound care steps for med techs", url: cdn("file_rM6ZbB3xuhPCpD2kc8AkcsX4"), format: "pdf" },
      { title: "Contact the Nurse", description: "When and how to reach the RN (staff sign-off)", url: cdn("file_54y1g9caGjypshzrJyyvkVSR"), format: "pdf" },
    ],
  },
  {
    name: "Staff Training",
    forms: [
      { title: "CNA Skills Training Form", description: "3-day CNA skills checklist with trainer sign-off", url: cdn("file_bgAiQqisujrV7ZRHoRJgM3xC"), format: "pdf" },
      { title: "CNA Training Time Record", description: "Log CNA training hours and signatures", url: cdn("file_ZI1CdfyeYuxsu5JcTf5uWMw4"), format: "pdf" },
      { title: "Medtech Skills Checklist", description: "Med tech competency checklist", url: cdn("file_6mf0EzJuvpFHcIx490XOnu95"), format: "pdf" },
      { title: "Medtech Training Time Record", description: "Log med tech training hours and signatures", url: cdn("file_5MPfPXOb2mkEMMQg7B4OLQnV"), format: "pdf" },
      { title: "Medication Technician Final Exam", description: "Final exam for med tech certification", url: cdn("file_Y5UI6FCMIU3YUS2QIDXYM6Cq"), format: "pdf" },
      { title: "Medtech Delegation", description: "Nurse delegation of tasks to med techs", url: cdn("file_gzVehNtbag2IzitZAZGqpEme"), format: "pdf" },
      { title: "TB Skin Test Form", description: "Tuberculosis skin test record", url: cdn("file_6YCM1PPya66Z6QtUAp8OJJcp"), format: "pdf" },
      { title: "TB Exemption", description: "Exemption record for TB skin testing", url: cdn("file_J2MjhBNScTHkC5y6ADs42TOX"), format: "word" },
      { title: "Core Competencies of Facility Training", description: "Utah Assisted Living Association 12 core competencies, in-service record and scoresheet", url: cdn("file_ICb5DsU68M4DBehJXZ7IkjB7"), format: "pdf" },
    ],
  },
  {
    name: "Hiring & Onboarding",
    forms: [
      { title: "Application for Employment", description: "Job application for new candidates", url: cdn("file_7evluTx7w7BHy9TUtI8KZZEY"), format: "word" },
      { title: "New Hire Packet", description: "Full packet of paperwork for new employees", url: cdn("file_i5w6Jk5mDWIEM6JIgPgpQnsA"), format: "word" },
      { title: "New Hire Orientation Checklist (Building)", description: "Building tour and orientation sign-off", url: cdn("file_bb3SMQna0zLtLIIfpPtZem7m"), format: "word" },
      { title: "Employee Handbook", description: "Abbington policies, benefits and acknowledgement form", url: cdn("file_lMs60AdUJZT9p9qyott1rT3V"), format: "pdf" },
      { title: "30-Day Onboarding Check-In", description: "Check-in conversation after the first month", url: cdn("file_9s34jV0o6By49HIUtTYNvagA"), format: "word" },
      { title: "Annual Performance Review", description: "Yearly employee review form", url: cdn("file_Ekso8HKOLoiIZPw4Ng0zLbfv"), format: "word" },
    ],
  },
  {
    name: "Department Training",
    forms: [
      { title: "Cook Training Checklist", description: "Food safety, temps, labeling and kitchen hygiene", url: cdn("file_GylMVk1vmd4uirx6YbP0Jo3u"), format: "pdf" },
      { title: "Dishwasher Training Checklist", description: "Daily dish room cleaning and hygiene steps", url: cdn("file_VZzq9uAwAiOlqjJZaPJGiNvL"), format: "pdf" },
      { title: "Server Training", description: "Dining room server training checklist", url: cdn("file_WLfOt9IDm6Ae05V4MXE6cGdB"), format: "word" },
      { title: "Front Desk Assistant Training", description: "Front desk duties and training checklist", url: cdn("file_mSe8TInt4ybxC1oGImQJTuiR"), format: "word" },
      { title: "Housekeeping Orientation & Training", description: "Housekeeping orientation checklist", url: cdn("file_93JHh7ihyvUVDY3OrCrmeo3C"), format: "word" },
    ],
  },
  {
    name: "Staff Tracking",
    forms: [
      { title: "Employee Compliance Tracker", description: "Spreadsheet of staff certifications and due dates", url: cdn("file_DKm6pYkePntHCqw1CyImT1Jk"), format: "excel" },
      { title: "Employee Immunization Tracker", description: "Spreadsheet of staff vaccines and TB results", url: cdn("file_4z0I5IqWSc6UCZy0LLawFivc"), format: "excel" },
    ],
  },
  {
    name: "Transportation",
    forms: [
      { title: "Transportation Appointment Form", description: "Request a ride to an appointment", url: cdn("file_t84j7azSgasTDzlIdiMJciqh"), format: "word" },
      { title: "Transportation Payment Contract", description: "Agreement for paid transportation services", url: cdn("file_KyA5EGSb86JwyY1jkt3wNO1B"), format: "word" },
    ],
  },
  {
    name: "Physician Forms",
    forms: [
      { title: "Physician Paperwork (St. George)", description: "Editable physician paperwork for St. George", url: cdn("file_exrSSyQ74Jq8ympIEtMtb6qN"), format: "word" },
    ],
  },
  {
    name: "Resident Lists (Med Tech Binder)",
    forms: [
      { title: "AL Self-Med List", description: "Residents who manage their own medications", url: cdn("file_PlwViOlkJCZ2thkbbPnNJpAi"), format: "word" },
      { title: "AL Diabetic Residents", description: "Residents with diabetes", url: cdn("file_cmjxE6k3Xx15EaeCz3IjwkGD"), format: "word" },
      { title: "AL Oxygen Residents", description: "Residents on oxygen", url: cdn("file_cJmkjATkEy6xMy8q3jBOrTVg"), format: "word" },
      { title: "AL Pacemakers", description: "Residents with pacemakers", url: cdn("file_OtcD5xev56FOn8xtB577n980"), format: "word" },
      { title: "AL Blood Thinner Residents", description: "Residents on blood thinners", url: cdn("file_44FK4Zof3Cnl9xbIrMU8YY7E"), format: "word" },
      { title: "AL Home Health Residents", description: "Residents receiving home health services", url: cdn("file_Mt34GDNweKIn138PUcXIXP6Y"), format: "word" },
      { title: "AL Hospice Residents", description: "Residents on hospice care", url: cdn("file_vMKu4DEKVSRugesnT5qt4Rll"), format: "word" },
      { title: "AL Side Rail / Bed Cane", description: "Residents using side rails or bed canes", url: cdn("file_8mBgKNy155HhbdFP7t6pzR5t"), format: "word" },
      { title: "AL Special Diet Orders", description: "Residents with special diet orders", url: cdn("file_i6rRbfpJbAPqGo7VheJfOyx5"), format: "word" },
    ],
  },
  {
    name: "Job Descriptions: Care & Nursing",
    forms: [
      { title: "Registered Nurse", description: "RN job description", url: cdn("file_K1dQfmjdolS2nWDZwyEqdbBE"), format: "word" },
      { title: "RN (Assessment RN)", description: "Assessment RN job description", url: cdn("file_bPGd8jLac3mIWrF4bnn6lC4A"), format: "word" },
      { title: "AL Manager", description: "Assisted living manager job description", url: cdn("file_x5838wWTrgZax7sEH3FTY0ve"), format: "word" },
      { title: "Memory Care Manager", description: "Memory care manager job description", url: cdn("file_KmaW2zMd1ERstO5pXWoXWRrW"), format: "word" },
      { title: "Med Tech", description: "Medication technician job description", url: cdn("file_MsXiHiB7VjBt23i4MT4IwJdi"), format: "word" },
      { title: "Lead CNA", description: "Lead CNA job description", url: cdn("file_58wYTGdc5w42FCa8daEv3ZQw"), format: "word" },
      { title: "CNA", description: "Certified nursing assistant job description", url: cdn("file_WyAPUzbZcSdn6Rbf7z3odQ4Y"), format: "word" },
      { title: "Abbington CNA Job Description", description: "Abbington-specific CNA job description", url: cdn("file_FLk3QO7D5tjOhaSBsgx8lD33"), format: "word" },
    ],
  },
  {
    name: "Job Descriptions: Leadership & Front Office",
    forms: [
      { title: "Executive Director", description: "Executive director job description", url: cdn("file_y0DRFVdOA246v7cYFfK2WFAj"), format: "word" },
      { title: "Assistant Executive Director", description: "Assistant executive director job description", url: cdn("file_6yB5CVZ3UVlQFs2YQwLRUTkH"), format: "word" },
      { title: "Marketing Director", description: "Marketing director job description", url: cdn("file_q5XX2ooIqWr31sKqegFNyUlH"), format: "word" },
      { title: "Move-In Coordinator", description: "Move-in coordinator job description", url: cdn("file_ZD03genYcDxDf7oWe7uGmggn"), format: "word" },
      { title: "Front Desk Manager / Receptionist", description: "Front desk manager job description", url: cdn("file_6GfaXrTZp59VN0h3XjFrk0Eh"), format: "word" },
      { title: "Front Desk / Receptionist", description: "Receptionist job description", url: cdn("file_e3uAsJQQDcfqmZ5PYz7SH0wQ"), format: "word" },
    ],
  },
  {
    name: "Job Descriptions: Dining",
    forms: [
      { title: "Food Service Director", description: "Food service director job description", url: cdn("file_KzY0jlGmb0M42NL9WEj0xvtu"), format: "word" },
      { title: "Server", description: "Dining server job description", url: cdn("file_UmwbfdUKMBC5dQn6xwoafb8A"), format: "word" },
      { title: "Dishwasher", description: "Dishwasher job description", url: cdn("file_3hS9wuJAFvjdUrLrBgCqeaRu"), format: "word" },
    ],
  },
  {
    name: "Job Descriptions: Maintenance & Housekeeping",
    forms: [
      { title: "Maintenance / Building Services Director", description: "Maintenance director job description", url: cdn("file_DeZ1qKex1Ym4aH962OoMbUi8"), format: "word" },
      { title: "Assistant Maintenance Director", description: "Assistant maintenance director job description", url: cdn("file_F6Y6SYmYwqOiQXiN49Y3c8Sn"), format: "word" },
      { title: "Housekeeping Supervisor", description: "Housekeeping supervisor job description", url: cdn("file_ARijDDY2RYNlTXGSZytTPoRi"), format: "word" },
      { title: "Housekeeper", description: "Housekeeper job description", url: cdn("file_l2hxpeS2StiQWS8LryavqBLQ"), format: "word" },
    ],
  },
  {
    name: "Job Descriptions: Activities & Transportation",
    forms: [
      { title: "Activities Director", description: "Activities director job description", url: cdn("file_7rKVcPg0fB3atWN5U0TwRsJ8"), format: "word" },
      { title: "Activities Assistant", description: "Activities assistant job description", url: cdn("file_NQ0QAd3bEMx3KUhRD3U8I85x"), format: "word" },
      { title: "Driver (2024)", description: "Driver job description", url: cdn("file_44o5er3TBMTxC3D01Fa4LxVb"), format: "word" },
    ],
  },
];
