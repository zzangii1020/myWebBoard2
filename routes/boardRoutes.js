// express module 불러오기
const express = require('express');

// 라우터 생성
const router = express.Router();

// 로그인 확인
function requireLogin(req, res, next) {
    if (!req.session || !req.session.userid) {
        return res.redirect('/users/login');
    }
    next();
}

// 모든 게시판 경로에 세션 로그인 확인 적용
router.use(requireLogin);

// 글 작성자 확인 (수정/삭제 GET, POST 공통)
async function requireOwner(req, res, next) {
    if (!/^\d+$/.test(req.params.idx)) {
        return res.status(400).send('잘못된 글번호입니다.');
    }
    try {
        const dbConn = require('../db/dbConnect');
        const [rows] = await dbConn.query('select * from board where idx = ?', [req.params.idx]);
        if (rows.length === 0) {
            return res.status(404).send('글이 존재하지 않습니다.');
        }
        if (rows[0].userid !== req.session.userid) {
            return res.status(403).send('글 작성자만 수정 또는 삭제할 수 있습니다.');
        }
        req.boardRow = rows[0];
        next();
    } catch (err) {
        console.error('글 작성자 확인 오류:', err);
        return res.status(500).send('글 작성자 확인 오류');
    }
}

// 라우팅 설정
router.route('/write')
    .get((req, res) => {
        res.render('write', {userid: req.session.userid});
    })
    .post(async (req, res) => {
        const userid = req.session.userid;
        const {title, content} = req.body;

        // 필수 입력값 확인
        if (!userid || !title || !content) {
            return res.status(400).send('필수값이 입력되지 않았습니다.');
        }

        // mysql 모듈 불러오기
        const dbConn = require('../db/dbConnect');

        

        // 글 등록
        try{
             let sql = "insert into board values(NULL, ?, ?, ?, 0, now(), '')";
             let [results] = await dbConn.query(sql, [userid, title, content]);
             console.log('글 등록 성공:', results);
             return res.redirect('/board/list');
        } catch(err) {
             console.error('쿼리 실행 오류:', err);
             return res.status(400).send('쿼리 실행 오류');
        }

    });


// 글 목록
router.route('/list{/*page}') // 선택적 파라메터로 page 받기
.get(async (req, res)=>{
    let page = req.params.page || 0; // 페이지 받기
    // 변수 설정
    let totalCount = 0; // 전체 글의 수
    let pageCount = 5; // 페이지 당 글의 수
    let totalPage = 0; // 전체 페이지 수
    let offset = 0; // 페이지의 시작 글 위치

    // db 연결
    let dbConn = require('../db/dbConnect');
    try{
        // 전체 글의 수 조회
        let sql = 'select count(*) as cnt from board';
        let [results] = await dbConn.query(sql);
        totalCount = results[0].cnt;
        totalPage = Math.ceil(totalCount/pageCount);
        if( page < 0 ) page = 0;
        if( page >= totalPage ) page = totalPage-1;
        offset = page * pageCount;
    } catch(err) {
        console.error('전체 글수 조회 오류:', err);
        return res.status(400).send('전체 글수 조회 오류');
    }

    // 페이지 글 목록 조회
    try{
        let sql = `select idx, userid, title, reg_date, hit from board order by idx desc limit ${offset}, ${pageCount}`;
        let [rows] = await dbConn.query(sql);
        return res.render('list', {rows: rows, page: page, totalPage: totalPage});
    }
    catch(err) {
        console.error(`${page} 페이지 글 목록 조회 오류:`, err);
        return res.status(400).send('게시판 목록 조회 오류');
    }
});
// 글 보기
router.route('/view/:idx')
.get(async (req, res)=>{
    let idx = req.params.idx;
    // 글 목록에서 전달한 페이지 번호 (없거나 잘못된 값이면 첫 페이지)
    const requestedPage = typeof req.query.page === 'string' && /^\d+$/.test(req.query.page) ? Number(req.query.page) : 0;
    const page = Number.isSafeInteger(requestedPage) ? requestedPage : 0;
    // db 연결
    let dbConn = require('../db/dbConnect');

    try{
        let sql = 'select * from board where idx = ?';
        let [rows] = await dbConn.query(sql, [idx]);
        if( rows.length == 0 ) return res.status(400).send('글이 존재하지 않습니다.');
        const isOwner = !!req.session?.userid && rows[0].userid === req.session.userid;

        // 글 작성자가 아닌 경우에만 조회수 증가
        if (!isOwner) {
            await dbConn.query('update board set hit = coalesce(hit, 0) + 1 where idx = ?', [idx]);
            [rows] = await dbConn.query(sql, [idx]);
            if (rows.length === 0) return res.status(404).send('글이 존재하지 않습니다.');
        }

        return res.render('view', { row: rows[0], page: page, isOwner: isOwner });
    } catch(err) {
        console.error(`${idx} 글번호 조회 오류:`, err);
        return res.status(400).send('글 조회 오류');
    }
});
//글 수정
router.route('/edit/:idx')
.all(requireOwner)
.get((req, res)=>{
    return res.render('edit', { row: req.boardRow });
})
.post(async (req, res)=>{
    let idx = req.params.idx;
    const {title, content} = req.body;
    if( !title || !content ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }
    const dbConn = require('../db/dbConnect');
    try{
        let sql = 'update board set title = ?, content = ? where idx = ? and userid = ?';
        let [results] = await dbConn.query(sql, [title, content, idx, req.session.userid]);
        if (results.affectedRows === 0) {
            return res.status(403).send('수정할 수 있는 글이 없거나 내용이 변경되지 않았습니다.');
        }
        return res.redirect('/board/list');
    } catch(err) {
        console.error('업데이트 쿼리 실행 오류:', err);
        return res.render('edit_res', {error:true});
    }
});
// 글 삭제
router.route('/del/:idx')
.all(requireOwner)
.get((req, res)=>{
    return res.render('del');
})
.post(async (req, res)=>{
    let idx = req.params.idx;
    const dbConn = require('../db/dbConnect');
    try{
        let sql = 'delete from board where idx = ? and userid = ?';
        let [results] = await dbConn.query(sql, [idx, req.session.userid]);
        if (results.affectedRows === 0) {
            return res.status(403).send('삭제할 수 있는 글이 없습니다.');
        }
        return res.redirect('/board/list');
    } catch(err) {
        console.error('삭제 쿼리 실행 오류:', err);
        return res.render('del_res', {error:true});
    }
});

module.exports = router;
