import { readConfig } from '../../apps/api/src/config.js';
import { createPool, withTransaction } from '../../apps/api/src/db/pool.js';

const squads = [
  {
    key: 1,
    name: 'Chennai Super Kings',
    shortName: 'CSK',
    players: [
      [101, 'Ari Vale', 'batter'],
      [102, 'Dev Rowan', 'batter'],
      [103, 'Neel Shore', 'batter'],
      [104, 'Kiran Fen', 'wicketkeeper'],
      [105, 'Ishan Dune', 'all_rounder'],
      [106, 'Ravi Beck', 'all_rounder'],
      [107, 'Amar Wells', 'all_rounder'],
      [108, 'Sid Marsh', 'bowler'],
      [109, 'Taran Cove', 'bowler'],
      [110, 'Jay Reed', 'bowler'],
      [111, 'Manu Flint', 'bowler'],
    ],
  },
  {
    key: 2,
    name: 'Royal Challengers Bengaluru',
    shortName: 'RCB',
    players: [
      [201, 'Aman Peak', 'batter'],
      [202, 'Varun Holt', 'batter'],
      [203, 'Nikhil Crag', 'batter'],
      [204, 'Rohan Fell', 'wicketkeeper'],
      [205, 'Dhruv Ridge', 'all_rounder'],
      [206, 'Veer Tarn', 'all_rounder'],
      [207, 'Kabir Tor', 'all_rounder'],
      [208, 'Om Stone', 'bowler'],
      [209, 'Adil Dale', 'bowler'],
      [210, 'Arun Glen', 'bowler'],
      [211, 'Samir Pike', 'bowler'],
    ],
  },
];

function fixtureId(key) {
  return `7a3ced86-6bda-4d55-bc87-${String(key).padStart(12, '0')}`;
}

let pool;
try {
  const config = readConfig();
  if (!config.DATABASE_URL) throw new Error('DATABASE_URL is required');
  pool = createPool(config);
  await withTransaction(pool, async client => {
    // Serialize seed commands before inserting rows with multiple unique keys.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext(current_schema()))', ['krikbuzz:demo-seed']);
    for (const squad of squads) {
      const teamId = fixtureId(squad.key);
      await client.query(`INSERT INTO teams (id, name, short_name) VALUES ($1, $2, $3)
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, short_name = EXCLUDED.short_name
        WHERE teams.name IS DISTINCT FROM EXCLUDED.name OR teams.short_name IS DISTINCT FROM EXCLUDED.short_name`, [teamId, squad.name, squad.shortName]);

      for (const [key, name, role] of squad.players) {
        await client.query(`INSERT INTO players (id, team_id, name, role) VALUES ($1, $2, $3, $4)
          ON CONFLICT (id) DO NOTHING`, [fixtureId(key), teamId, name, role]);
      }
    }

    await client.query(`INSERT INTO matches (id, home_team_id, away_team_id, status)
      VALUES ('demo', $1, $2, 'scheduled') ON CONFLICT (id) DO NOTHING`,
    squads.map(squad => fixtureId(squad.key)));
  });
  console.log('Demo fixture available');
} catch (error) {
  if (error.code === '23505' && error.constraint) {
    console.error(`Demo seed failed: a fixture name already belongs to a different ID (${error.constraint})`);
  } else if (!pool) {
    console.error('Demo seed failed: check database configuration');
  } else {
    console.error(`Demo seed failed${error.code ? ` (${error.code})` : ''}`);
  }
  process.exitCode = 1;
} finally {
  await pool?.end();
}
