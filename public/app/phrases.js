/* The demo script from the PRD, and 20 scripted phrases for measuring accuracy and speed.
   Each phrase starts from a small page. `want` checks the page; `claude` marks phrases no built-in rule covers. */
(function (G) {
  const C = G.Clack;
  C.DEMO = ['Okay, so there’s a department with like three verticals.', 'And those verticals are A, B, C.', 'A has 12 people, B has 8 and C has 5.', 'B also has two teams, design and research.', 'Sorry, one second, someone’s at the door.', 'When a request comes in, it goes to A, then B reviews it. If B rejects it, it goes back to A.', 'Actually, C has 6 people.', 'Undo that.', 'Show the people as a chart.'];
  const web = { op: 'add_block', type: 'web', root: 'Department', children: ['A', 'B', 'C'], noun: 'verticals' };
  const table = { op: 'add_block', type: 'table', columns: ['People'], rows: [['A', '12'], ['B', '8'], ['C', '5']] };
  const flow = { op: 'add_block', type: 'flow', steps: ['Order placed', 'Payment', 'Packing'] };
  const last = p => p.blocks[p.blocks.length - 1] || {}, has = (p, type, ...ns) => p.blocks.some(b => b.type === type && ns.every(n => (type === 'notes' ? b.items.map(i => i.text) : [...C.names(b), b.title || '']).some(x => C.norm(x).includes(C.norm(n))))), same = (p, q) => JSON.stringify(p.blocks) === JSON.stringify(q.blocks);
  const kids = (p, n) => { const h = C.findNode(p.blocks[0], n); return h ? h.n.children.map(c => C.norm(c.label)).join() : ''; };
  C.PHRASES = [
    { say: 'There’s a company with four departments.', want: p => last(p).type === 'web' && last(p).root.children.length === 4 },
    { say: 'Our product has three modules, billing, search and reports.', want: p => has(p, 'web', 'billing', 'search', 'reports') },
    { say: 'Those verticals are sales, support and design.', on: [{ ...web, children: [null, null, null] }], want: p => has(p, 'web', 'sales', 'support', 'design') && p.blocks.length === 1 },
    { say: 'Sales has 20 people, support has 12 and design has 6.', want: p => has(p, 'table', 'sales', 'support', 'design') },
    { say: 'B has 9 people now.', on: [table], want: p => C.rowOf(p.blocks[0], 'B').cells[0] === '9' },
    { say: 'Actually, C has 6 people, not 5.', on: [table], want: p => p.blocks[0].rows.length === 3 && C.rowOf(p.blocks[0], 'C').cells[0] === '6' },
    { say: 'Make that a chart.', on: [table], want: p => p.blocks[0].type === 'chart' },
    { say: 'No, put A under B.', on: [web], want: p => C.findNode(p.blocks[0], 'A').parent.label === 'B' },
    { say: 'First the user signs up, then they verify email, then they add a card.', want: p => last(p).type === 'flow' && last(p).nodes.length === 3 },
    { say: 'There are three risks, cost, time and hiring.', want: p => has(p, 'cards', 'cost', 'time', 'hiring') },
    { say: 'Under the mobile team you’d find people doing iOS on one side and Android on the other.', claude: 1, want: p => has(p, 'web', 'mobile', 'ios', 'android') },
    { say: 'Sales went from 10 in January to 20 in February and then 35 in March.', claude: 1, want: p => last(p).type === 'chart' && last(p).rows.length === 3 },
    { say: 'The basic plan is 10 dollars with 5 users, and the pro plan is 30 dollars with 20 users.', claude: 1, want: p => last(p).type === 'table' && last(p).rows.length === 2 && last(p).columns.length === 2 },
    { say: 'If the payment fails we send it to manual review.', on: [flow], claude: 1, want: p => p.blocks.length === 1 && has(p, 'flow', 'review') },
    { say: 'Oh wait, I got that wrong, B is really 7.', on: [table], claude: 1, want: p => C.rowOf(p.blocks[0], 'B').cells[0] === '7' && p.blocks.length === 1 },
    { say: 'What worries me is that we don’t have a vendor yet and the budget isn’t signed off.', claude: 1, want: p => p.blocks.length > 0 && ['cards', 'notes'].includes(last(p).type) },
    { say: 'Under A there’s also a small group that only does hiring.', on: [web], claude: 1, want: p => p.blocks.length === 1 && C.findNode(p.blocks[0], 'A').n.children.length === 1 },
    { say: 'Okay, now further there is some improvement I want to do in department A. I want to bring down and implement like feature A, feature B, and feature C.', on: [web], want: p => p.blocks.length === 2 && kids(p, 'A') === '' && has(p, 'cards', 'feature a', 'feature b', 'feature c') },
    { say: 'So for department B what I’m thinking is we get search in there, then alerts, and maybe a dashboard later on.', on: [web], claude: 1, want: p => p.blocks.length === 2 && kids(p, 'B') === '' && has(p, 'cards', 'search', 'alerts', 'dashboard') },
    { say: 'With alerts, the idea is the manager gets a ping whenever something breaks.', on: [web, { op: 'add_block', type: 'cards', title: 'Improvements in department B', items: ['Search', 'Alerts'] }], claude: 1, want: p => p.blocks.length === 2 && /manager/i.test(p.blocks[1].items[1].detail) },
    { say: 'One important thing is that legal has to sign off before we launch.', on: [web], want: p => p.blocks.length === 2 && has(p, 'notes', 'legal has to sign off') },
    { say: 'We decided the launch moves to March.', claude: 1, want: p => has(p, 'notes', 'march') },
    { say: 'Did you get lunch yet? I’m starving, honestly.', on: [web], claude: 1, still: 1, want: same },
    { say: 'Let me just find the right tab, it’s somewhere here.', on: [table], claude: 1, still: 1, want: same },
    { say: 'Yeah, I agree with what Priya said earlier.', on: [web], claude: 1, still: 1, want: same }
  ];
})(globalThis);
