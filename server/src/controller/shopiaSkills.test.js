// Tests of the skills of Shopia: node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseSkill, loadSkills, skillsPrompt } = require('./shopiaSkills');

const valid = '---\nname: ma-competence\nquand: "le plus cher"\n---\n1. Appelle member_gifts.\n2. Réponds.\n';

test('a valid skill file is parsed', () => {
  const skill = parseSkill(valid, 'x.md');
  assert.strictEqual(skill.name, 'ma-competence');
  assert.strictEqual(skill.when, '"le plus cher"');
  assert.match(skill.steps, /^1\. Appelle member_gifts\./);
});

test('the name defaults to the file name, Windows line endings are accepted', () => {
  assert.strictEqual(parseSkill('---\nquand: x\n---\nÉtapes', 'fichier.md').name, 'fichier');
  assert.strictEqual(parseSkill(valid.replace(/\n/g, '\r\n'), 'x.md').name, 'ma-competence');
});

test('files without header or without steps are not skills', () => {
  assert.strictEqual(parseSkill('juste du texte', 'x.md'), null);
  assert.strictEqual(parseSkill('---\nname: vide\n---\n   \n', 'x.md'), null);
  assert.strictEqual(parseSkill('', 'x.md'), null);
  assert.strictEqual(parseSkill(null, 'x.md'), null);
});

test('a very long skill is cut', () => {
  assert.ok(parseSkill(`---\nname: long\n---\n${'a'.repeat(5000)}`, 'x.md').steps.length <= 1500);
});

test('a directory is loaded in file order, invalid files and other files are ignored', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-'));
  try {
    fs.writeFileSync(path.join(directory, 'b.md'), valid.replace('ma-competence', 'deuxieme'));
    fs.writeFileSync(path.join(directory, 'a.md'), valid.replace('ma-competence', 'premiere'));
    fs.writeFileSync(path.join(directory, 'casse.md'), 'pas de header');
    fs.writeFileSync(path.join(directory, 'notes.txt'), valid);
    assert.deepStrictEqual(loadSkills(directory).map((s) => s.name), ['premiere', 'deuxieme']);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a missing directory gives no skill (no crash)', () => {
  assert.deepStrictEqual(loadSkills(path.join(os.tmpdir(), 'does-not-exist-skills')), []);
});

test('the prompt section lists the skills, and is empty without skill', () => {
  const text = skillsPrompt([parseSkill(valid, 'x.md')]);
  assert.match(text, /^Compétences/);
  assert.match(text, /## ma-competence — quand : "le plus cher"/);
  assert.strictEqual(skillsPrompt([]), '');
});

test('the skills delivered with the application are valid', () => {
  const skills = loadSkills(path.join(__dirname, '..', 'shopia-skills'));
  assert.deepStrictEqual(skills.map((s) => s.name), ['cadeaux-d-une-personne', 'comparer-les-prix', 'idees-cadeaux', 'ou-acheter']);
  skills.forEach((skill) => assert.ok(skill.when && skill.steps.length > 100, skill.name));
});
