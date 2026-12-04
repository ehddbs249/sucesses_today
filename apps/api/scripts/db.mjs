// Docker 없이 로컬 Postgres를 띄우는 개발용 스크립트. Ctrl+C로 종료.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const databaseDir = fileURLToPath(new URL('../.pgdata', import.meta.url));
const port = Number(process.env.PGPORT ?? 5432);

const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'todo',
  password: 'todo',
  port,
  persistent: true,
});

if (!existsSync(`${databaseDir}/PG_VERSION`)) {
  await pg.initialise();
}
await pg.start();

for (const name of ['todo', 'todo_test']) {
  try {
    await pg.createDatabase(name);
    console.log(`created database "${name}"`);
  } catch {
    // 이미 존재
  }
}

console.log(`Postgres ready on postgresql://todo:todo@localhost:${port} (Ctrl+C to stop)`);

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
