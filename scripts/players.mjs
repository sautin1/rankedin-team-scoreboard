// Prints the registered players of a RankedIn tournament as config entries:
//   npm run players -- 76621
const id = process.argv[2];
if (!id) {
  console.error('Usage: npm run players -- <rankedin tournament id>');
  process.exit(1);
}
const api = 'https://api.rankedin.com/v1/tournament';
const classes = await (await fetch(`${api}/GetPlayersTabAsync?id=${id}`)).json();
const players = [];
for (const c of classes) {
  const data = await (await fetch(`${api}/GetPlayersForClassAsync?tournamentId=${id}&tournamentClassId=${c.Id}&language=en`)).json();
  for (const p of data.Participants) {
    for (const e of [p.Participant.FirstPlayer, p.Participant.SecondPlayer]) {
      if (e?.Id > 0 && e.RankedinId) players.push({ id: e.RankedinId, name: e.Name });
    }
  }
}
console.log(players.map((p) => `        ${JSON.stringify(p)}`).join(',\n'));
