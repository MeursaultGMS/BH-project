/*
Sections
S1- config, constants, room photos


*/
//S1
const
KEY = 'bh-portal-v2', //localstorage key [v2 = new data shape]
HOUSE = 'Sampaguita Boardinghouse' //name shown on receipts and title

const TYPES =['Single', 'Studio', 'Bedspace']; //allowed room types

const ROOM_IMG = {
    Single: 'single.png',
    Studio: 'studiotype.png',
    Bedspace: 'bedspacer.png' }; //photo file
    const TYPE_LABEL = {
    Single: 'Single room - private, 1 bed',
    Studio: 'Studio room - private, with own space',
    Bedspace: 'Bedspace - shared room, 1 bed' }; //short description

    //S2 small helpers
    //db = all data
    //SESS = logged in users
    //ov = owner overview
    let db, SESS = {
        tenant: null,
        staff: null }
        lookup = null,
        pick ='',
        done = null;
    let overview = {
        inc: 'month', //income filter
        rep: 'month', //report filter
        pf: 'All', //payments page
        pm: '', //due-date pill
        pt: '', //history month
        mm: "" }; //history tenant

        const $ = s => 
            document.querySelector(s);
        const esc = s => 
            String(s).replace(/[&<>"]/g,
                c => (
                    {
                        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
                    }[c]
                )
            ); //stop Html injection 
            
            const peso = n => '₱' + Number(n).toLocaleString('en-PH'); //1500 > ₱1,500
            const today = () => { //YYYY-MM-DD
                const d = new Date();
                return new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,10)
            }
            const digits = s => String(s).replace(/\D/g,'');//keeps only numbers
            const nid = () => ++db.seq; //creates id
            const save = () => {
                try{
                    localStorage.setItem(KEY, JSON.stringify(db)) }
                    catch (e){
                }
            }//small popup message
            