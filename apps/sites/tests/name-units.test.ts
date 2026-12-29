import { describe, expect, it } from 'vitest';
import { joinsNext, nameUnits } from '../src/lib/name-units';

const units = (name: string) => nameUnits(name).filter((u) => u.trim());

describe('a compound name stays together', () => {
  it.each([
    ['الشيخ الدكتور عبد الرحمن المنصوري', ['الشيخ', 'الدكتور', 'عبد الرحمن', 'المنصوري']],
    ['الشيخ عبد الله بن عبد العزيز المنصوري', ['الشيخ', 'عبد الله', 'بن عبد العزيز', 'المنصوري']],
    ['عَبْدُ الرَّحْمٰنِ وعبد الله لأبي بكر', ['عَبْدُ الرَّحْمٰنِ', 'وعبد الله', 'لأبي بكر']],
    ['أبو بكر وأم سلمة وابن تيمية فاطمة بنت محمد', ['أبو بكر', 'وأم سلمة', 'وابن تيمية', 'فاطمة', 'بنت محمد']],
    ['أ.د. محمد', ['أ.د. محمد']],
    ['Sh. Abdullah bin Abdulaziz Almansouri', ['Sh. Abdullah', 'bin Abdulaziz', 'Almansouri']],
    ['Prof. Dr. Abd al Rahman Ibn Umar', ['Prof. Dr. Abd al Rahman', 'Ibn Umar']],
    ['Umm Ayman BINT Ali', ['Umm Ayman', 'BINT Ali']],
    // whole words only
    ['عبدالله معبد البنا', ['عبدالله', 'معبد', 'البنا']],
    ['Shaykh Abdullah Binali Albani', ['Shaykh', 'Abdullah', 'Binali', 'Albani']],
  ])('%s', (name, want) => {
    expect(units(name)).toEqual(want);
    expect(nameUnits(name).join('')).toBe(name);
  });

  it('keeps the spaces a name was written with, and a last word that waits for nothing', () => {
    expect(nameUnits('Abu  Bakr\u00a0Ali').join('')).toBe('Abu  Bakr\u00a0Ali');
    expect(units('Abu\u00a0Bakr Ali')).toEqual(['Abu\u00a0Bakr', 'Ali']);
    expect(units('مركز عبد')).toEqual(['مركز', 'عبد']);
    expect(joinsNext('الرحمن')).toBe(false);
  });
});
