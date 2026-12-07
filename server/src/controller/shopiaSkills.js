/**
 * Skills of Shopia: instructions written in plain French (one Markdown file per
 * skill, in server/src/shopia-skills) that tell the model which tool to use for
 * which kind of question. They are read at startup and added to the system prompt,
 * which stays identical from one request to the next (prompt caching).
 *
 * A file looks like:
 *   ---
 *   name: comparer-les-prix
 *   quand: "le plus cher", "le moins cher", "budget", "combien"
 *   ---
 *   1. Appelle member_gifts ...
 */
const fs = require('fs');
const path = require('path');

const logger = require('../logger');

const MAX_SKILL_CHARS = 1500;
const DEFAULT_DIR = path.join(__dirname, '..', 'shopia-skills');

/** Parses the text of a skill file; returns { name, when, steps } or null when it is not valid. */
const parseSkill = (text, fileName = 'skill') => {
  const match = String(text || '').replace(/\r\n?/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return null;
  const header = {};
  match[1].split('\n').forEach((line) => {
    const pair = line.match(/^\s*([a-zA-Z_]+)\s*:\s*(.*?)\s*$/);
    if (pair) header[pair[1].toLowerCase()] = pair[2];
  });
  const name = (header.name || fileName.replace(/\.md$/i, '')).trim();
  const steps = match[2].trim();
  if (!name || !steps) return null;
  return { name, when: (header.quand || header.when || '').trim(), steps: steps.slice(0, MAX_SKILL_CHARS) };
};

/** Reads the skills of a directory (sorted by file name, so the prompt is stable). Invalid files are ignored with a warning. */
const loadSkills = (directory = process.env.SHOPIA_SKILLS_DIR || DEFAULT_DIR) => {
  let files;
  try {
    files = fs.readdirSync(directory).filter((file) => /\.md$/i.test(file)).sort();
  } catch (error) {
    logger.warn(`Shopia: no skills directory (${directory}): ${error.message}`);
    return [];
  }
  const skills = [];
  files.forEach((file) => {
    try {
      const skill = parseSkill(fs.readFileSync(path.join(directory, file), 'utf8'), file);
      if (skill) skills.push(skill);
      else logger.warn(`Shopia: skill file ignored (no valid header / empty): ${file}`);
    } catch (error) {
      logger.warn(`Shopia: skill file ignored (${file}): ${error.message}`);
    }
  });
  return skills;
};

/** The skills as the section of the system prompt. */
const skillsPrompt = (skills) =>
  skills.length === 0
    ? ''
    : [
        'Compétences (suis-les selon la demande) :',
        ...skills.map((skill) => `## ${skill.name}${skill.when ? ` — quand : ${skill.when}` : ''}\n${skill.steps}`),
      ].join('\n');

let cached = null;
/** The skills, read once (restart the server to apply a change). */
const getSkills = () => {
  if (!cached) cached = loadSkills();
  return cached;
};

module.exports = { parseSkill, loadSkills, skillsPrompt, getSkills, resetSkills: () => { cached = null; } };
