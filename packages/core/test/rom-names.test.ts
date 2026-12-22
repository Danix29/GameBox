import { describe, expect, it } from 'vitest';
import { cleanRomFilename, ROM_EXTENSIONS } from '../src/index.ts';

const cases: Record<string, readonly (readonly [string, string])[]> = {
  'drops regions, languages and revisions': [
    ['Metroid Fusion (Europe) (En,Fr,De,Es,It).gba', 'Metroid Fusion'],
    ['Super Mario World (USA).sfc', 'Super Mario World'],
    ['Pokemon - Edicion Esmeralda (Spain).gba', 'Pokemon - Edicion Esmeralda'],
    ['Sonic (Japan, USA) (Rev 1).bin', 'Sonic'],
    ['Zelda (E) (M5) [!].nds', 'Zelda'],
    ['Tetris (World) (Rev A).nes', 'Tetris'],
    ['Okami (USA) (En,Es) (v2.00).iso', 'Okami'],
    ['F-Zero X (USA) (Zh-Hant+Pt-BR).z64', 'F-Zero X'],
    ['Doom (NTSC-U) (Beta 2) (1996-03-31).z64', 'Doom'],
  ],
  'drops dump marks, versions and identifiers': [
    ['Hades [0100535012974000][v131072].nsp', 'Hades'],
    ['Hades [v1.0.2] [US].xci', 'Hades'],
    ['Celeste 01002B30028F6000 v1.4.0.nsp', 'Celeste'],
    ['Fire Emblem [T+Esp1.0_Translators][b1].gba', 'Fire Emblem'],
    ['Metal Gear Solid (Disc 1) (Rev 1) [SLUS-00594].cue', 'Metal Gear Solid'],
    ['SLES_527.60 - God of War.iso', 'God of War'],
    ['Persona 5 BLES02247.pkg', 'Persona 5'],
    ['Animal Crossing (0004000000086300).cia', 'Animal Crossing'],
    ['Mario Kart Wii (Europe) (NKit).rvz', 'Mario Kart Wii'],
    ['Ridge Racer (Track 01 of 12).bin', 'Ridge Racer'],
    ['Final Fantasy VII - Disc 2.chd', 'Final Fantasy VII'],
    ['Shantae (Unl) (Aftermarket).gba', 'Shantae'],
  ],
  'keeps what belongs to the title': [
    ['Tetris (Tengen).nes', 'Tetris (Tengen)'],
    ['Carmen Sandiego (Junior Detective) (USA).nes', 'Carmen Sandiego (Junior Detective)'],
    ['1942 (Japan, USA).nes', '1942'],
    ['1943 - The Battle of Midway (USA).nes', '1943 - The Battle of Midway'],
    ['2048.nds', '2048'],
    ['Pokemon Version 2.gba', 'Pokemon Version 2'],
    ['Street Fighter II\'.sfc', 'Street Fighter II\''],
    ['Mega Man X4.bin', 'Mega Man X4'],
    ['Dr. Mario 64.z64', 'Dr. Mario 64'],
    ['Yoshi! (Europe).nes', 'Yoshi!'],
    ['Pokémon Púrpura.xci', 'Pokémon Púrpura'],
    ['ペルソナ (Japan).iso', 'ペルソナ'],
    ['Discworld.bin', 'Discworld'],
    ['Hack (Kit + USA).iso', 'Hack (Kit + USA)'],
    ['NBA 2K24.nsp', 'NBA 2K24'],
  ],
  'reads scene names, set numbers and filed articles': [
    ['Super.Mario.Odyssey.xci', 'Super Mario Odyssey'],
    ['Super_Mario_Odyssey_(USA).xci', 'Super Mario Odyssey'],
    ['F.E.A.R.iso', 'F.E.A.R'],
    ['S.T.A.L.K.E.R.Shadow.of.Chernobyl.iso', 'S.T.A.L.K.E.R Shadow of Chernobyl'],
    ['Mr.Driller.nds', 'Mr.Driller'],
    ['0123 - Advance Wars (E).nds', 'Advance Wars'],
    ['Legend of Zelda, The - A Link to the Past (USA).sfc', 'The Legend of Zelda - A Link to the Past'],
    ['Pitufos, Los (Spain).nes', 'Los Pitufos'],
    ['Live, Die, Repeat.iso', 'Live, Die, Repeat'],
  ],
  'survives anything': [
    ['', ''],
    ['.iso', ''],
    ['(USA).iso', 'USA'],
    ['[PROTOTYPE].iso', 'PROTOTYPE'],
    ['[].iso', '[]'],
    ['Game (Europe.iso', 'Game (Europe'],
    ['Notes.txt', 'Notes.txt'],
    ['C:\\Roms\\GBA\\Golden Sun (Europe).gba', 'Golden Sun'],
    ['/home/me/roms/Golden Sun.gba', 'Golden Sun'],
    ['GOLDEN SUN.GBA', 'GOLDEN SUN'],
  ],
};

describe('cleanRomFilename', () => {
  for (const [name, pairs] of Object.entries(cases)) {
    it.each(pairs)(`${name}: %s`, (filename, title) => {
      expect(cleanRomFilename(filename)).toBe(title);
    });
  }
  it.each(ROM_EXTENSIONS)('knows .%s', (extension) => {
    expect(cleanRomFilename(`Golden Sun (Europe).${extension}`)).toBe('Golden Sun');
  });
  it('stays fast and short with hostile names', () => {
    const started = Date.now();
    for (const piece of ['(', '[', '(USA', '.a', ' - ', 'disc ', '((((a)', 'v1.0', ', The']) {
      expect(cleanRomFilename(piece.repeat(20_000)).length).toBeLessThanOrEqual(200);
    }
    expect(Date.now() - started).toBeLessThan(500);
  });
});
