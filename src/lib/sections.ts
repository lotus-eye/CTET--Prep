export interface SectionInfo {
  code: string
  name: string
  short: string
  papers: string
}

/** Known CTET sections, in the order they appear on the home screen. */
export const SECTIONS: SectionInfo[] = [
  { code: 'CDP', name: 'Child Development & Pedagogy', short: 'CDP', papers: 'Paper I & II' },
  { code: 'SCI', name: 'Science', short: 'Science', papers: 'Paper II' },
  { code: 'MATH', name: 'Mathematics', short: 'Maths', papers: 'Paper I & II' },
  { code: 'EVS', name: 'Environmental Studies', short: 'EVS', papers: 'Paper I' },
  { code: 'SST', name: 'Social Studies', short: 'Social St.', papers: 'Paper II' },
  { code: 'ENG', name: 'English (Language)', short: 'English', papers: 'Paper I & II' },
  { code: 'HIN', name: 'Hindi (Language)', short: 'Hindi', papers: 'Paper I & II' },
]

export function sectionInfo(code: string): SectionInfo {
  return SECTIONS.find((s) => s.code === code) ?? { code, name: code, short: code, papers: '' }
}

/** Sort section codes: known sections first in their fixed order, then the rest alphabetically. */
export function sortSections(codes: string[]): string[] {
  const order = (c: string) => {
    const i = SECTIONS.findIndex((s) => s.code === c)
    return i === -1 ? 100 : i
  }
  return [...codes].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
}
