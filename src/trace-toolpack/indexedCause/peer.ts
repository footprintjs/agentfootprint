// Lazy loaded as a unit. Older peers lack these named exports, so importing
// observe never links them until this optional capability is requested.
export {
  writeSqliteCommitIndex,
  openSqliteCommitIndex,
  createStoredCommitRecordGraph,
} from 'foottrace/cause';
