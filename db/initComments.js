// myWebBoard2 댓글 테이블 준비: node db/initComments.js
// 기존 board.idx와 동일한 정수 타입을 사용하여 외래키를 생성한다.
const db = require('./dbConnect');

async function initComments() {
    const [columns] = await db.query("show columns from board like 'idx'");
    const type = columns[0]?.Type;
    if (typeof type !== 'string' || !/^(tinyint|smallint|mediumint|int|integer|bigint)(\(\d+\))?( unsigned)?( zerofill)?$/i.test(type)) {
        throw new Error('board.idx의 정수 타입을 확인할 수 없습니다.');
    }
    await db.query(
        'create table if not exists mywebboard2_comments (' +
        'id bigint unsigned not null auto_increment primary key, ' +
        'board_idx ' + type + ' not null, ' +
        'userid varchar(255) not null, ' +
        'content text not null, ' +
        'reg_date datetime not null default current_timestamp, ' +
        'index idx_mwb2_comments_board (board_idx), ' +
        'constraint fk_mwb2_comments_board foreign key (board_idx) references board(idx) on delete cascade' +
        ') engine=InnoDB default charset=utf8mb4'
    );
    await db.query('select id, board_idx, userid, content, reg_date from mywebboard2_comments limit 0');
    console.log('댓글 테이블 준비 완료: mywebboard2_comments');
}

initComments().catch(err => {
    console.error('댓글 테이블 준비 실패:', err.message);
    process.exitCode = 1;
}).finally(() => db.end());
