/**
 * The tutorial crowd: about 25 profile-only members with ordinary names on
 * `@example.com`, for the user directory, the review queue and the dashboard.
 * Nobody signs in as them (no Auth user), as with the default crowd.
 *
 * They share `@example.com` with the accounts people do sign in as, so the
 * prune recognises them by `TUTORIAL_CROWD_EMAILS`, not by domain. Append to
 * `PEOPLE` rather than insert: the event plans in `users.ts` pick people by
 * position.
 */

import type { TablesInsert } from "../../../../src/lib/supabase/database.types.ts";
import {
  nonUbcProfile,
  studentProfile,
  type MembershipSlug,
  type SeedProfile,
} from "../users.ts";

type UniYear = NonNullable<TablesInsert<"user_info">["year"]>;

interface Person {
  first: string;
  last: string;
  pronouns: string;
  membership: MembershipSlug | null;
  interests: string[];
  birthDate: string;
}

type CrowdPerson =
  | (Person & { type: "student"; faculty: string; major: string; year: UniYear })
  | (Person & { type: "nonUbc"; school: string; year: UniYear });

const ARTS = "Faculty of Arts";
const SCIENCE = "Faculty of Science";
const APSC = "Faculty of Applied Science";
const SAUDER = "Sauder School of Business";

export const PEOPLE: CrowdPerson[] = [
  { type: "student", first: "Alice", last: "Brown", pronouns: "she/her", faculty: ARTS, major: "Cognitive Systems", year: "3", membership: "explorer", interests: ["UX research", "Accessibility"], birthDate: "2004-02-11" },
  { type: "student", first: "Sam", last: "Lee", pronouns: "he/him", faculty: SCIENCE, major: "Computer Science", year: "4", membership: "innovator", interests: ["Prototyping", "Design systems"], birthDate: "2003-06-02" },
  { type: "student", first: "Maya", last: "Patel", pronouns: "she/her", faculty: ARTS, major: "Psychology", year: "2", membership: null, interests: ["UX research", "Behavioural science"], birthDate: "2005-09-19" },
  { type: "student", first: "Chris", last: "Wilson", pronouns: "he/him", faculty: APSC, major: "Mechanical Engineering", year: "3", membership: "explorer", interests: ["Prototyping", "Industrial design"], birthDate: "2004-01-27" },
  { type: "student", first: "Emma", last: "Johnson", pronouns: "she/her", faculty: ARTS, major: "Visual Arts", year: "4", membership: "innovator", interests: ["Visual design", "Typography"], birthDate: "2003-03-08" },
  { type: "student", first: "Daniel", last: "Kim", pronouns: "he/him", faculty: SAUDER, major: "Business Technology Management", year: "3", membership: null, interests: ["Product strategy", "Entrepreneurship"], birthDate: "2004-07-14" },
  { type: "student", first: "Olivia", last: "Martin", pronouns: "she/her", faculty: ARTS, major: "English Literature", year: "2", membership: "explorer", interests: ["Content design", "UX writing"], birthDate: "2005-04-30" },
  { type: "student", first: "Lucas", last: "Garcia", pronouns: "he/him", faculty: SCIENCE, major: "Computer Science", year: "5+", membership: "innovator", interests: ["Interaction design", "Creative coding"], birthDate: "2001-12-05" },
  { type: "student", first: "Sophia", last: "Nguyen", pronouns: "she/her", faculty: SCIENCE, major: "Statistics", year: "3", membership: null, interests: ["Data visualization", "UX research"], birthDate: "2004-10-21" },
  { type: "student", first: "Ethan", last: "Clark", pronouns: "he/him", faculty: APSC, major: "Electrical Engineering", year: "2", membership: "explorer", interests: ["Interaction design", "Prototyping"], birthDate: "2005-05-16" },
  { type: "student", first: "Ava", last: "Wright", pronouns: "she/they", faculty: ARTS, major: "Media Studies", year: "4", membership: "innovator", interests: ["Motion design", "Visual storytelling"], birthDate: "2003-08-09" },
  { type: "student", first: "Noah", last: "Walker", pronouns: "he/him", faculty: SAUDER, major: "Marketing", year: "1", membership: null, interests: ["Branding", "Service design"], birthDate: "2006-03-22" },
  { type: "student", first: "Mia", last: "Robinson", pronouns: "she/her", faculty: SCIENCE, major: "Cognitive Systems", year: "4", membership: "explorer", interests: ["Accessibility", "Inclusive design"], birthDate: "2003-11-13" },
  { type: "student", first: "Liam", last: "Turner", pronouns: "he/him", faculty: SCIENCE, major: "Mathematics", year: "3", membership: null, interests: ["Information architecture", "Data visualization"], birthDate: "2004-04-04" },
  { type: "student", first: "Chloe", last: "Adams", pronouns: "she/her", faculty: APSC, major: "Computer Engineering", year: "4", membership: "innovator", interests: ["Design systems", "Front-end development"], birthDate: "2003-02-17" },
  { type: "student", first: "Ryan", last: "Scott", pronouns: "he/him", faculty: ARTS, major: "Geography", year: "2", membership: null, interests: ["Civic tech", "Maps"], birthDate: "2005-07-28" },
  { type: "student", first: "Grace", last: "Hall", pronouns: "she/her", faculty: SCIENCE, major: "Biology", year: "1", membership: "explorer", interests: ["Health tech", "UX research"], birthDate: "2006-01-09" },
  { type: "student", first: "Leo", last: "Young", pronouns: "he/him", faculty: ARTS, major: "Economics", year: "3", membership: null, interests: ["Product strategy", "Behavioural science"], birthDate: "2004-09-01" },
  { type: "student", first: "Zoe", last: "King", pronouns: "she/her", faculty: ARTS, major: "Cognitive Systems", year: "2", membership: "innovator", interests: ["Interaction design", "Prototyping"], birthDate: "2005-03-12" },
  { type: "student", first: "Owen", last: "Baker", pronouns: "he/him", faculty: APSC, major: "Integrated Engineering", year: "5+", membership: null, interests: ["Service design", "Sustainability"], birthDate: "2001-06-25" },
  { type: "student", first: "Nora", last: "Hill", pronouns: "she/her", faculty: ARTS, major: "Design", year: "3", membership: "explorer", interests: ["Visual design", "Sustainability"], birthDate: "2004-12-30" },
  { type: "student", first: "Adam", last: "Green", pronouns: "he/him", faculty: SCIENCE, major: "Computer Science", year: "2", membership: null, interests: ["Game design", "Prototyping"], birthDate: "2005-08-18" },
  { type: "student", first: "Ella", last: "Campbell", pronouns: "she/her", faculty: ARTS, major: "Art History", year: "4", membership: "innovator", interests: ["Typography", "Visual design"], birthDate: "2003-05-06" },
  { type: "nonUbc", first: "Max", last: "Mitchell", pronouns: "he/him", school: "Simon Fraser University", year: "3", membership: "non-ubc", interests: ["Interaction design", "Visual design"], birthDate: "2004-06-06" },
  { type: "nonUbc", first: "Ivy", last: "Roberts", pronouns: "she/her", school: "Emily Carr University of Art and Design", year: "4", membership: null, interests: ["Illustration", "Motion design"], birthDate: "2003-09-09" },
];

export function crowdEmail(person: CrowdPerson): string {
  return `${person.first}.${person.last}@example.com`.toLowerCase();
}

/** `alice-brown`, for idempotency keys. */
export function crowdHandle(person: CrowdPerson): string {
  return `${person.first}-${person.last}`.toLowerCase();
}

/** Every tutorial crowd address: how the prune recognises the crowd. */
export const TUTORIAL_CROWD_EMAILS: readonly string[] = PEOPLE.map(crowdEmail);

export function crowdProfile(person: CrowdPerson, index: number): SeedProfile {
  const common = {
    firstName: person.first,
    lastName: person.last,
    pronouns: person.pronouns,
    birthDate: person.birthDate,
    interests: person.interests,
    phone: `60455503${String(index).padStart(2, "0")}`,
  };
  return person.type === "student"
    ? studentProfile({
        ...common,
        // Eight digits, distinct, and no pattern `validateStudentNumber` rejects.
        studentNumber: 32_000_000 + index * 104_729,
        faculty: person.faculty,
        major: person.major,
        year: person.year,
      })
    : nonUbcProfile({
        ...common,
        schoolInstitution: person.school,
        studentStatus: "undergraduate",
        year: person.year,
      });
}

/** The answer to "What year of study are you in?" */
export function crowdYear(person: CrowdPerson): string {
  return person.year;
}
