// Ready-made public decks. The first choice in each row is the correct one; it is moved to a
// fixed place per question so the answers are not all "A".
import type { DatabaseSync } from "node:sqlite";

type Row = [question: string, right: string, wrong1: string, wrong2: string, wrong3: string];
const DECKS: Record<string, { title: string; rows: Row[] }> = {
  math: { title: "Math warm-up", rows: [
    ["What is 7 × 8?", "56", "54", "63", "48"],
    ["What is 144 ÷ 12?", "12", "14", "11", "16"],
    ["Which of these is a prime number?", "29", "27", "33", "39"],
    ["What is 15% of 200?", "30", "15", "35", "20"],
    ["How many degrees are in the angles of a triangle, added together?", "180", "90", "270", "360"],
    ["What is the square root of 81?", "9", "8", "7", "18"],
    ["What is 3/4 written as a decimal?", "0.75", "0.34", "0.25", "1.33"],
    ["What is the area of a rectangle 6 wide and 4 tall?", "24", "20", "10", "48"],
    ["If 2x + 6 = 14, what is x?", "4", "10", "6", "8"],
    ["How many sides does a hexagon have?", "6", "5", "7", "8"],
  ] },
  science: { title: "Science basics", rows: [
    ["What is the chemical formula for water?", "H₂O", "CO₂", "O₂", "NaCl"],
    ["Which planet is closest to the Sun?", "Mercury", "Venus", "Earth", "Mars"],
    ["What gas do plants take in during photosynthesis?", "Carbon dioxide", "Oxygen", "Nitrogen", "Hydrogen"],
    ["What is the powerhouse of the cell?", "Mitochondrion", "Nucleus", "Ribosome", "Cell wall"],
    ["At sea level, water boils at what temperature in Celsius?", "100", "90", "120", "80"],
    ["What force pulls objects toward the Earth?", "Gravity", "Friction", "Magnetism", "Tension"],
    ["What is the chemical symbol for gold?", "Au", "Ag", "Gd", "Go"],
    ["Which organ pumps blood around the body?", "Heart", "Liver", "Lung", "Kidney"],
    ["What is the largest planet in the Solar System?", "Jupiter", "Saturn", "Neptune", "Uranus"],
    ["Which of these animals is a mammal?", "Dolphin", "Shark", "Penguin", "Crocodile"],
  ] },
  geography: { title: "World geography", rows: [
    ["What is the capital of Japan?", "Tokyo", "Kyoto", "Osaka", "Seoul"],
    ["Which is the largest ocean?", "Pacific", "Atlantic", "Indian", "Arctic"],
    ["On which continent is Egypt mainly located?", "Africa", "Asia", "Europe", "South America"],
    ["What is the capital of Ethiopia?", "Addis Ababa", "Nairobi", "Asmara", "Khartoum"],
    ["Mount Everest is part of which mountain range?", "Himalayas", "Andes", "Alps", "Rockies"],
    ["Which country has the largest area?", "Russia", "Canada", "China", "United States"],
    ["What is the capital of Australia?", "Canberra", "Sydney", "Melbourne", "Perth"],
    ["The Amazon River flows mainly through which country?", "Brazil", "Argentina", "Mexico", "Spain"],
    ["Which desert covers much of northern Africa?", "Sahara", "Gobi", "Kalahari", "Atacama"],
    ["What is the capital of Canada?", "Ottawa", "Toronto", "Vancouver", "Montreal"],
  ] },
  history: { title: "History highlights", rows: [
    ["In which year did the Second World War end?", "1945", "1918", "1939", "1950"],
    ["Who was the first person to walk on the Moon?", "Neil Armstrong", "Buzz Aldrin", "Yuri Gagarin", "John Glenn"],
    ["The pyramids of Giza were built in which civilization?", "Ancient Egypt", "Ancient Rome", "Maya", "Persia"],
    ["At the Battle of Adwa in 1896, Ethiopia defeated which country?", "Italy", "Britain", "France", "Portugal"],
    ["Who painted the Mona Lisa?", "Leonardo da Vinci", "Michelangelo", "Raphael", "Rembrandt"],
    ["The Berlin Wall fell in which year?", "1989", "1975", "1991", "1961"],
    ["Which empire was ruled by Julius Caesar's heir Augustus?", "Roman", "Ottoman", "Mongol", "Greek"],
    ["Who is credited with inventing the movable-type printing press in Europe?", "Johannes Gutenberg", "Isaac Newton", "Thomas Edison", "Galileo Galilei"],
    ["In which year did Christopher Columbus first reach the Americas?", "1492", "1066", "1607", "1776"],
    ["Who was the first President of the United States?", "George Washington", "Abraham Lincoln", "Thomas Jefferson", "John Adams"],
  ] },
  tech: { title: "Computers and the web", rows: [
    ["What does CPU stand for?", "Central processing unit", "Computer power unit", "Core program utility", "Central print unit"],
    ["How many bits are in one byte?", "8", "4", "16", "10"],
    ["Which language runs natively in web browsers?", "JavaScript", "Python", "C", "Ruby"],
    ["What does HTML describe?", "The structure of a web page", "A database", "A network cable", "An image format"],
    ["What is 1010 in binary as a decimal number?", "10", "8", "12", "5"],
    ["Which device directs traffic between networks?", "Router", "Monitor", "Keyboard", "Scanner"],
    ["What does RAM hold?", "Data in use right now", "Files forever", "The screen image only", "Printer jobs only"],
    ["What does the S in HTTPS stand for?", "Secure", "Simple", "Server", "Static"],
    ["Which of these is an operating system?", "Linux", "Firefox", "Photoshop", "Google"],
    ["What does a compiler do?", "Translates source code into another form", "Cools the processor", "Stores passwords", "Draws the desktop"],
  ] },
  english: { title: "English and grammar", rows: [
    ["Which word is a noun?", "Library", "Quickly", "Bright", "Run"],
    ["What is the plural of child?", "Children", "Childs", "Childes", "Childrens"],
    ["Which word means the same as happy?", "Joyful", "Gloomy", "Weary", "Timid"],
    ["What is the past tense of go?", "Went", "Goed", "Gone to", "Going"],
    ["Which word is an adjective?", "Gentle", "Gently", "Gentleness", "Gentled"],
    ["What is the opposite of ancient?", "Modern", "Old", "Historic", "Aged"],
    ["Which sentence is correct?", "She doesn't like tea.", "She don't like tea.", "She doesn't likes tea.", "She not like tea."],
    ["What punctuation ends a question?", "Question mark", "Comma", "Colon", "Apostrophe"],
    ["Which word rhymes with light?", "Kite", "Lift", "Late", "Lit"],
    ["A word that replaces a noun is called a what?", "Pronoun", "Adverb", "Preposition", "Conjunction"],
  ] },
};

export function seedStarterDecks(db: DatabaseSync) {
  const insert = db.prepare(`INSERT OR IGNORE INTO quizzes(id, owner, title, questions, status, visibility, author)
    VALUES (?, 'system', ?, ?, 'published', 'public', 'Trivia Showdown')`);
  for (const [key, deck] of Object.entries(DECKS)) {
    const questions = deck.rows.map(([text, right, ...wrong], i) => {
      const answerIndex = (i * 3 + key.length) % 4;
      return { text, options: [...wrong.slice(0, answerIndex), right, ...wrong.slice(answerIndex)], answerIndex };
    });
    insert.run("starter-" + key, deck.title, JSON.stringify(questions));
  }
}
