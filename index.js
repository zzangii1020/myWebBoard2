require('dotenv').config();

const express = require('express');

// path 모듈
const path = require('path');
//crypto모듈
const crypto = require('crypto');

// 서버 생성
const app = express();

// 포트 설정
const PORT = Number(process.env.PORT) || 3000;

app.set('view engine', 'ejs')
app.set('views', path.join(__dirname, 'views'));

app.use(express.static(path.join(__dirname, 'public')));



//바디파서
app.use(express.json());
app.use(express.urlencoded({extended:true}));

// 세션 설정
const session = require('express-session');
app.use( session({
    secret: crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: true,
    cookie: {
        maxAge: 1000*60*60*24
    }
}));


// 메인 페이지 접속
app.get('/', (req, res)=>{
    if( req.session.userid ) {
        return res.redirect('/board/list');
    } else {
        return res.redirect('/users/login');
    }
});

// 라우터 미들웨이
app.use('/users', require('./routes/userRoutes'));
app.use('/board', require('./routes/boardRoutes'));


// 서버 실행
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running on port:${PORT}`);
});