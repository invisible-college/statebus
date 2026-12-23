bus = require('../statebus')()
util = require('util')
fs = require('fs')
bus.label = 'bus'
statelog_indent++

// Include the test functions
var {test, run_tests, log, assert, delay} = require('../statebus').testing

// Calls then() as soon as condition() is true, checking every 5ms, and fails
// the test if it isn't true within 3 seconds.  Tests wait for what they're
// waiting for, rather than for a fixed time like setTimeout(check, 60),
// because on a busy machine the check can run before what it's waiting for.
//
// To check that something *didn't* happen, a test still waits a fixed time.
// A busy machine can only make that check too lenient, never fail it.
function wait_for (condition, then, limit = 3000) {
    var started = Date.now()
    ;(function check () {
        if (condition()) return then()
        if (Date.now() - started > limit)
            assert.fail('Waited ' + limit + 'ms for ' + condition)
        setTimeout(check, 5)
    })()
}

// Make sure we have all the npm packages installed
try {
    var reqs = 'sockjs chokidar websocket bcrypt-nodejs'.split(' ')
    for (var i=0; i<reqs.length; i++) require(reqs[i])
} catch (e) {
    console.log(e)
    console.warn('#### Yo!  You need to run "npm install sockjs chokidar websocket bcrypt-nodejs"')
    process.exit(1)
}


// Equality tests
test(function equality (done) {
    var equality_tests = [
        [1, 1, true],
        [1, 3, false],
        [NaN, NaN, true],
        [NaN, undefined, false],
        [null, {}, false],
        [null, null, true],
        [[], [], true],
        [{}, [], false],
        [{}, {}, true],
        [[1], [], false],
        [[1], [1], true],
        [[1], [1, 1], false],
        [[{}], [{}], true],
        [{a:[]}, {a:[]}, true],
        [{a:[]}, {}, false],
        [[[[]]], [[[]]], true],
        [[[[]]], [[[[]]]], false],
        [[[{a:3,b:4}]], [[{b:4,a:3}]], true],
        [[[{a:3,b:4}]], [[{b:4,a:4}]], false],
        [function () {}, function () {}, false],
        [require, require, true],
        [require, function () {}, false],
        [{key:'f'}, {key:'f'}, true]
    ]

    for (var i=0; i<equality_tests.length; i++) {
        assert(bus.deep_equals(equality_tests[i][0],
                               equality_tests[i][1])
               === equality_tests[i][2],
               'Equality test failed forward', equality_tests[i])

        assert(bus.deep_equals(equality_tests[i][1],
                               equality_tests[i][0])
               === equality_tests[i][2],
               'Equality test failed backward', equality_tests[i])
    }

    done()
})

test(function validation (done) {
    var v_tests = [
        ['something', 'string', true],
        ['something', 'something', true],
        ['something', 3, false],
        [3, 3, true],
        [3, 'number', true],
        [3, 'string', false],
        [3, {}, false],
        [3, [], false],
        [{}, {}, true],
        [{}, {'key': 'string'}, false],
        [{}, {'?key': 'string'}, true],
        [{key: 3}, {'?key': 'string'}, false],
        [{key: '/foo'}, {key: 'string'}, true],
        [{a: 2, b: [], c: 'foo'},           {a: 'number', b: 'array', c: 'string'}, true],
        [{a: 2, b: [], c: 'foo', d: false}, {a: 'number', b: 'array', c: 'string'}, false],
        [{a: false}, {a: 'boolean'}, true],
        [{a: 1, b: 2}, {a: 1}, false],
        [{a: 1, b: 2}, {a: 1, '*':'*'}, true],
        [{a: 2, b: 2}, {a: 1, '*':'*'}, false]
    ]

    for (var i=0; i<v_tests.length; i++)
        assert(bus.validate(v_tests[i][0], v_tests[i][1]) === v_tests[i][2],
               'Validation test failed', v_tests[i])

    done()
})

test(function applying_patches (done) {
    var tests = [
        ['0', '[0] = "1"', '1'],
        [['0'], '[0] = "1"', ['1']],
        [['0'], '[0] = [1]', [[1]]],
        ['', '[0:0] = "something"', 'something'],
        ['hello', '[-0:-0] = " there"', 'hello there'],
        [{}, '.foo = "bar"', {foo: 'bar'}],
        [{a:1}, '.a = true', {a: true}],
        [[1,2,3], '[1:1] = [4, 5, 6]', [1, 4, 5, 6, 2, 3]],
        [[1,2,3], '[-0:-0] = 0', [1, 2, 3, 0]],
        [[1,2,3], '[-1] = 0', [1, 2, 0]],
        [[1,2,3], '[-1:-0] = [0]', [1, 2, 0]],
        [[1,2,3], '[-1:-0] = [0, 0, 0]', [1, 2, 0, 0, 0]]
    ]

    for (var i=0; i<tests.length; i++) {
        var x = bus.apply_patch(tests[i][0], tests[i][1])
        assert(bus.deep_equals(x, tests[i][2]),
               `Patch applied wrong ${JSON.stringify(tests[i])} got ${x}`)
    }
    done()
})

test(function prune (done) {
    var boose = require('../statebus')()
    boose.save({key: 'nark', _: 333666})
    var a = {key: 'funny',
             b: {key: 'farty', booger: 3}}
    assert(!boose.prune(a).b.booger)
    var b = {key: 'farty',
             a: a,
             arr: [1, 3, a, {key: 'nark', ___: 999}]}
    done()
})

test(function auto_vars (done) {
    var n = require('../statebus')()
    n('r/*').to_fetch = function (rest, o) {return {rest: rest, o: o}}
    log(n.fetch('r/3'))
    assert(n.fetch('r/3').rest === '3')
    assert(n.fetch('r/3').o === undefined)

    n('v/*').to_fetch = function (vars, star) {return {vars: vars, rest: star}}
    log(n.fetch('v/[3,9 4]').rest)
    log(n.fetch('v/[3,9 4]').rest.match(/$Bad/))
    assert(n.fetch('v/[3,9 4]').rest === '[3,9 4]')

    log(n.fetch('v/[3,9 4]').vars)
    log(n.fetch('v/[3,9 4]').vars.match(/^Bad/))
    assert(n.fetch('v/[3,9 4]').vars.match(/^Bad/))
    assert(Array.isArray(n.fetch('v/[3,4]').vars))

    n('a/*').to_save = function (t, k, obj) {
        log('k:', k, 't:', t, 'o:', obj)
        assert(k === 'a/foo')
        assert(typeof obj === 'object')
        assert(obj.i >= 0 && obj.i <= 4)
        assert(Object.keys(obj).length === 2)
        assert(t.version)
        t.done()
    }
    for (var i=0; i<4; i++)
        n.save({key: 'a/foo', i:i})

    log('Forgetting things now')
    n('v/*').to_forget = function (vars, star) {log('(from auto_vars) forgot v/' + star)}
    n.forget('v/[3,9 4]')
    n.forget('v/[3,4]')

    done()
})

test(function serve_options (done) {
    // A server on a port we choose, without a file store, and with certs
    // that don't exist, so it serves without encryption
    var certs = 'testcerts'
    var b = require('../statebus').serve({
        port: 31829,
        file_store: false,
        certs: {private_key: certs+'/pk', certificate: certs+'/cert'},
    })
    b.save({key: 'foo', body: 'is this served?'})

    // It answers on that port with what we saved
    setTimeout(() => {
        require('http').get('http://localhost:31829/foo', (res) => {
            var body = ''
            res.on('data', (data) => body += data)
            res.on('end', () => {
                assert.deepEqual(JSON.parse(body), {key: 'foo', body: 'is this served?'})
                done()
            })
        }).on('error', (e) => assert.fail('The server on port 31829 did not answer: ' + e.message))
    }, 60)
})

test(function transactions (done) {
    var bus = require('../statebus')()
    bus.honk = 'statelog'
    bus.label = 'tranny'

    // Test to_fetch handlers with t.done()
    bus('foo1').to_fetch = function (t) {
        log('to_fetching foo1')
        setTimeout(()=>{
            log('returning something for foo1')
            t.done({something: 'yeah'})
        }, 0)
    }
    var foo1 = bus.fetch('foo1')
    assert(!foo1.something)
    setTimeout(() => { log('test foo1'); assert(foo1.something === 'yeah') }, 10)

    // And return a value directly
    bus('foo2').to_fetch = (t) => { return {something: 'yeah'} }
    var foo2 = bus.fetch('foo2')
    setTimeout(() => { log('test foo2'); assert(foo2.something === 'yeah') }, 10)


    // Set up some rocks
    log('Set up some rocks')
    bus.save({key: 'rock1', a:1})
    bus.save({key: 'rock2', a:1})
    bus.save({key: 'softrock1', a:1})
    bus.save({key: 'softrock2', a:1})

    // Test to_save handlers with t.done(o), t.abort, 'done', 'abort'
    bus('rock1').to_save = (t) => {setTimeout(()=>{ t.abort() }, 0)}
    bus('rock2').to_save = ( ) => {return 'abort'}
    bus('softrock1').to_save = (t) => {setTimeout(()=>{ t.done() }, 0)}
    bus('softrock2').to_save = ( ) => {return 'done'}
    
    //bus.honk = true
    setTimeout(() => {
        log('Save some changes')
        bus.save({key: 'rock1', a:2})
        bus.save({key: 'rock2', a:2})
        bus.save({key: 'softrock1', a:2})
        bus.save({key: 'softrock2', a:2})

        setTimeout(() => {
            log('Check if the saves worked...')
            assert(bus.cache.rock1.a == 1)
            assert(bus.cache.rock2.a == 1)
            assert(bus.cache.softrock1.a == 2)
            assert(bus.cache.softrock2.a == 2)

            // Test the delete handlers with t.done(o), t.abort, 'done', 'abort'
            log("Now let's delete")
            bus('rock1').to_delete = (t) => {setTimeout(()=>{ t.abort() }, 0)}
            bus('rock2').to_delete = ( ) => {return 'abort'}
            bus('softrock1').to_delete = (t) => {setTimeout(()=>{ t.done() }, 0)}
            bus('softrock2').to_delete = ( ) => {return 'done'}
            
            log('Delete some rocks')
            bus.delete('rock1')
            bus.delete('rock2')
            bus.delete('softrock1')
            bus.delete('softrock2')

            setTimeout(() => {
                log("Test if the deletes worked")
                assert(bus.cache.rock1)
                assert(bus.cache.rock2)
                assert(!bus.cache.softrock1)
                assert(!bus.cache.softrock2)
                done()
            }, 10)

        }, 10)
    }, 20)
})

test(function url_translation (done) {
    var tests = [
        ['foo', 'foo'],
        [['a', 'b'], ['a', 'b']],
        [{key: 'a'}, {key: '/a'}],
        [{key: 'a', f: '3'}, {key: '/a', f: '3'}],
        [{a: {b: {key: 'a'}}}, {a: {b: {key: '/a'}}}],
        [{a: {b: {_key: ['a', 'b']}}}, {a: {b: {_key: ['/a', '/b']}}}],
        [{a: {b: {bombs_key: ['a', 1]}}}, {a: {b: {bombs_key: ['/a', 1]}}}],
        [{a: {b: {_key: ['a', {_key: 'b'}]}}}, {a: {b: {_key: ['/a', {_key: '/b'}]}}}],
        [{a: ['a', {_key: 'b'}]}, {a: ['a', {_key: '/b'}]}],
    ]
    for (var i=0; i<tests.length; i++) {
        log('Testing', i, JSON.stringify(tests[i][0]))
        var trans = bus.translate_keys(tests[i][0], function (k) {return '/' + k})
        assert(bus.deep_equals(trans, tests[i][1]),
               'Bad translation: ' + JSON.stringify(trans))
    }
    done()
})

test(function translate_fields (done) {
    // Translate Statebus -> Proxy format
    var tests1 = [
        [{key: 'foo', link: 'boo'}, {key: 'foo', link: 'boo'}],
        [{_key: 'foo', link: 'boo'}, {key: 'foo', link: 'boo'}],
        [{__key: 'foo', link: 'boo'}, {_key: 'foo', link: 'boo'}],
        [[{_key: 'foo', link: 'boo'}], [{key: 'foo', link: 'boo'}]],
        [{a: [{_key: 'foo'}]}, {a: [{key: 'foo'}]}]
    ]

    // Translate Proxy -> Statebus format
    var tests2 = [
        [{key: 'foo', link: 'boo'}, {_key: 'foo', link: 'boo'}],
        [{_key: 'foo', link: 'boo'}, {__key: 'foo', link: 'boo'}],
        [[{_key: 'foo', link: ['boo']}], [{__key: 'foo', link: ['boo']}]]
    ]

    // Test 1
    var tests = tests1
    for (var i=0; i<tests.length; i++) {
        var trans = bus.translate_fields(tests[i][0], bus.keyed_2_proxied)
        assert(bus.deep_equals(trans, tests[i][1]),
               'Bad translation1: ' + i + ' ' + JSON.stringify(trans))
    }

    // Test 2
    tests = tests2
    for (var i=0; i<tests2.length; i++) {
        var trans = bus.translate_fields(tests[i][0], bus.proxied_2_keyed)
        assert(bus.deep_equals(trans, tests[i][1]),
               'Bad translation2: ' + i + ' ' + JSON.stringify(trans))
    }

    log('Passed translate_fields')
    done()
})

test(function basics (done) {
    bus('basic wait').to_fetch = function () {
        setTimeout(function () {bus.save.fire({key:'basic wait', a:1})},
                   30)
    }

    var count = 0
    bus(function () {
        var v = bus.fetch('basic wait')
        log('On round', count, 'we see', v)
        if (count == 0)
            assert(!v.a)
        if (count == 1) {
            assert(v.a)
            bus.forget()
            done()
        }
        count++
    })
})

// Multi-handlers
test(function multiple_handlers1 (done) {
    var cuss = require('../statebus')()
    var ran = []
    cuss('foo').to_fetch = () => {ran.push(1); log('do nothing 1')}
    cuss('foo').to_fetch = () => {ran.push(2); log('do nothing 2')}
    cuss('foo').to_fetch = () => (ran.push(3), log('doing something'), {b: 3})
    cuss.fetch('foo', (o) => {
        log('Multi-handle got', o)

        // Every handler ran, and we got the one value
        assert.deepEqual(ran, [1, 2, 3])
        assert(o.b === 3, 'Got ' + JSON.stringify(o))
        cuss.forget()
        setTimeout(()=>{done()})
    })
})

test(function multiple_handlers2 (done) {
    var cuss = require('../statebus')()
    var ran = []
    cuss('foo').to_save = (o) => {ran.push(1); log('do nothing 1')}
    cuss('foo').to_save = (o) => {ran.push(2); log('do nothing 2')}
    cuss('foo').to_save = (o) => {ran.push(3); log('doin something'); cuss.save.fire(o)}
    //cuss('foo').to_save = (o) => {log('doin abortion'); cuss.save.abort(o)}
    cuss.save({key: 'foo', b: 55})
    log('over and out')
    setTimeout(()=>{
        // Every handler ran, and the one that fired the save stored it
        assert.deepEqual(ran, [1, 2, 3])
        assert(cuss.cache.foo.b === 55, 'Stored ' + JSON.stringify(cuss.cache.foo))
        done()
    })
})

// Callbacks are reactive
test(function fetch_with_callback (done) {
    var count = 0

    function bbs() {
        return bus.bindings('bar', 'on_save').map(
            function (f){return bus.funk_name(f)})
    }
    function cb (o) {
        count++
        // log(bbs().length + ' bindings in cb before fetch')
        var bar = bus.fetch('bar')
        log('cb called', count, 'times', 'bar is', bar, 'foo is', o)
        // log(bbs().length + ' bindings in cb after fetch')
    }

    // log(bbs().length+ ' bindings to start')

    // Fetch a foo
    bus.fetch('foo', cb)                             // Call 1

    // Fire a foo
    wait_for(() => count === 1, function () {
        // log(bbs().length + ' bindings after first fetch')

        log('firing a new foo')
        // log(bbs().length + ' bindings')
        bus.save.fire({key: 'foo', count:count})       // Call 2

        // Fire a bar, which the callback depends on
        wait_for(() => count === 2, function () {
            log('firing a new bar')
            // log(bbs().length+ ' bindings')
            bus.honk = true
            bus.save.fire({key: 'bar', count:count})   // Call 3
            log('fired the new bar')
            //log(bus.bindings('bar', 'on_save'))

            // Done
            setTimeout(function () {
                assert(count === 2, '2!=' + count)
                bus.forget('foo', cb)
                //bus.forget('bar', cb)
                done()
            }, 50)
        })
    })
})

test(function fetch_once (done) {
    var calls = 0
    bus.fetch('fetch_once', function cb (o) {
        calls++
        log('Fetch_once called', calls)
        assert(calls < 2, 'Fetch-once called twice')
        bus.forget('fetch_once', cb)
    })
    bus.save.fire({key: 'fetch_once', _: 0})
    setTimeout(()=> { bus.save.fire({key: 'fetch_once', _: 1}) }, 10)
    setTimeout(()=> { bus.save.fire({key: 'fetch_once', _: 2}) }, 20)
    setTimeout(()=> { done() }, 30 )
})

test(function once (done) {
    bus('takeawhile').to_fetch = (t) => {
        setTimeout(_=> t.return({_: 3}), 150)
    }
    bus.once(_=> {
        var x = bus.fetch('takeawhile')
        var y = bus.fetch('changing')
        log('running the once func! loading is', bus.loading())
        assert(!bus.cache.certified)
        bus.save({key: 'whendone', certified: true})
    })

    delay(50, _=> assert(!bus.fetch('whendone').certified))
    delay(10, _=> bus.save({key: 'changing', _: 1}))
    delay(10, _=> bus.save({key: 'changing', _: 2}))
    delay(150, _=> assert(bus.fetch('whendone').certified))
    delay(10, _=> bus.save({key: 'changing', _: 3}))
    delay(10, _=> bus.save({key: 'changing', _: 4}))
    delay(30, _=> done())
})

// If there's an on_fetch handler, the callback doesn't return
// until the handler fires a value
test(function fetch_remote (done) {
    var count = 0

    // The moon responds in 30ms
    bus('moon').to_fetch =
        function (k) { setTimeout(function () {bus.save.fire({key:k})},30) }
    function cb (o) {
        count++
        var moon = bus.fetch('hey over there')
        log('cb called', count, 'times')
    }

    // Fetch a moon
    bus.fetch('moon', cb)       // Doesn't call back yet
    assert(count === 0, '0!=' + count)

    // Then there's a moonshot
    wait_for(() => count > 0, function () {
        assert(count === 1, '1!=' + count)
        bus.forget('moon', cb)
        done()
    })
})

// Multiple batched fires might trigger duplicate reactions
test(function duplicate_fires (done) {
    var calls = new Set()
    var count = 0
    var dupes = []
    function cb (o) {
        count++
        if (calls.has(o.n)) dupes.push(o.n)
        calls.add(o.n)
        log('cb called', count, 'times with', calls)
    }

    // Fetch a foo
    bus.fetch('foo', cb)                   // Call 1
    assert(count === 1, '1!=' + count)

    // Fire a foo
    setTimeout(function () {
        log('Firing a few new foos')
        bus.save.fire({key: 'foo', n:0})     // Skipped
        bus.save.fire({key: 'foo', n:1})     // Skipped
        bus.save.fire({key: 'foo', n:2})     // Skipped
        bus.save.fire({key: 'foo', n:3})     // Call 2
        log("ok, now let's see what happens.")
    }, 30)

    // Done, once it's been called again, and given a moment for any more calls
    wait_for(() => count >= 2, function () {
        setTimeout(function () {
            assert(count === 2, '2!=' + count)
            assert(dupes.length === 0, 'CB got duplicate calls ' + dupes)
            log('Well, that went smoothly!')
            bus.forget('foo', cb)
            //bus.forget('bar', cb)
            done()
        }, 20)
    })
})

// Identity fires shouldn't infinite loop
test(function identity (done) {
    var key = 'kooder'
    var count = 0
    function fire () { bus.save.fire({key: 'kooder', count: count}) }
    bus(key).to_fetch = function () { setTimeout(fire, 10) }
    function cb() {
        count++
        log('cb called', count, 'times')
        bus.save.fire(bus.fetch('new'))
    }
    bus.fetch(key, cb)

    // Done, once it's been called, and given a moment for any more calls
    wait_for(() => count >= 1, function () {
        setTimeout(function () {
            // Calls:
            //  1. Initial call
            //  2. First return from pending fetch
            assert(count === 1, 'cb called '+count+'!=1 times')
            bus.forget(key, cb)
            bus(key).to_fetch.delete(fire)
            done()
        }, 20)
    })
})


// bus.forget() within a callback
test(function forgetting (done) {
    var key = 'kooder'
    var count = 0
    function fire () { log('firing!'); bus.save.fire({key: key, count: count}) }
    bus(key).to_fetch = function () { setTimeout(fire, 10) }

    function cb (o) {
        count++
        log('cb2 called', count, 'times', 'on', o)

        if (count > 2) assert(false, 'cb2 too many calls')
        if (count > 1) {
            log('cb2 forgetting', key)
            bus.forget(key, cb)
            log('forgot.')
        }
    }

    bus.fetch(key, cb)

    // Fire once it has arrived, and then fire again after cb2 forgets
    wait_for(() => count === 1, function () {
        fire()
        wait_for(() => count === 2, function () {
            fire()

            // Done
            setTimeout(function () {
                assert(count === 2, "Count should be 2 but is " + count)
                bus(key).to_fetch.delete(fire)
                done()
            }, 20)
        })
    })
})

// Can we return an object that fetches another?
test(function nested_fetch (done) {
    function outer () { return {inner: bus.fetch('inner') } }
    bus('outer').to_fetch = outer
    log('fetching the outer wrapper')
    var obj = bus.fetch('outer')
    log('Ok, we fetched:', obj)
    assert(obj.inner.key === 'inner')
    bus.save({key: 'inner', c: 1})
    assert(obj.inner.c === 1)

    log('vvv Grey line follows (cause outer fetched inner) vvv')

    // Done
    setTimeout(function () {
        bus('outer').to_fetch.delete(outer)
        done()
    }, 10)
})

// Russian dolls
test(function russian_doll_nesting (done) {
    var nothing = 3
    function big () { return {middle: bus.fetch('middle') } }
    function middle () { return {small: bus.fetch('small') } }
    function small () { return {nothing: nothing} }
    bus('big').to_fetch = big
    bus('middle').to_fetch = middle
    bus('small').to_fetch = small

    log('fetching')
    var obj = bus.fetch('big')
    log('we got', obj)

    // The first fetch gets all three, nested
    assert(obj.middle.small.nothing === 3, 'Got ' + JSON.stringify(obj))

    setTimeout(function () {
        bus.fetch('big', function (o) {
            nothing = 5
            log('About to update small')
            bus.save.fire({key: 'small', something: nothing})
            log('We did it.')
        })}, 10)

    setTimeout(function () {
        bus.fetch('big', function ruskie (o) {
            nothing = 50
            var small = bus.fetch('small')
            log()
            log('Second try.  Small starts as', small)
            bus.save.fire({key: 'small', something: nothing})
            log('Now it is', bus.fetch('small'))
        })}, 15)


    // Done
    setTimeout(function () {
        // Each nested object is the one in the cache, so big shows the last
        // change to small
        assert(bus.cache.big.middle === bus.cache.middle && bus.cache.middle.small === bus.cache.small,
               'big holds copies of middle or small')
        assert(bus.cache.big.middle.small.something === 50, 'big shows ' + JSON.stringify(bus.cache.big))

        bus('big').to_fetch.delete(big)
        bus('middle').to_fetch.delete(middle)
        bus('small').to_fetch.delete(small)
        done()
    }, 50)
})

test(function some_handlers_suicide (done) {
    // These handlers stop reacting after they successfully complete:
    // 
    //   .on_save
    //   .to_save
    //   .to_forget
    //   .to_delete
    //
    // Ok, that's everyting except for a .to_fetch handler, which
    // runs until its key has been forget()ed.

    // Each handler reads an input key, and counts how often it runs
    var runs = {to_save: 0, on_save: 0, to_delete: 0, to_fetch: 0}
    bus.save({key: 'suicide/input', n: 1})
    bus('suicide/saved').to_save = function (o, t) { runs.to_save++; bus.fetch('suicide/input'); t.done() }
    bus('suicide/saved').on_save = function (o) { runs.on_save++; bus.fetch('suicide/input') }
    bus('suicide/deleted').to_delete = function (k, t) { runs.to_delete++; bus.fetch('suicide/input'); t.done() }
    bus('suicide/fetched').to_fetch = function (k) { runs.to_fetch++; return {n: bus.fetch('suicide/input').n} }

    // Run each one once
    bus.save({key: 'suicide/deleted', x: 1})
    bus.save({key: 'suicide/saved', x: 1})
    bus.delete('suicide/deleted')
    function keep_fetching (o) {}
    bus.fetch('suicide/fetched', keep_fetching)

    // When the input changes, only the .to_fetch runs again
    wait_for(() => runs.to_save && runs.on_save && runs.to_delete && runs.to_fetch, () => {
        assert.deepEqual(runs, {to_save: 1, on_save: 1, to_delete: 1, to_fetch: 1})
        bus.save({key: 'suicide/input', n: 2})

        wait_for(() => runs.to_fetch === 2, () => {
            assert.deepEqual(runs, {to_save: 1, on_save: 1, to_delete: 1, to_fetch: 2})

            // Once its key has been forgotten, which statebus does 200ms
            // after its last fetch lets go, the .to_fetch stops too
            bus.forget('suicide/fetched', keep_fetching)
            setTimeout(() => {
                bus.save({key: 'suicide/input', n: 3})
                setTimeout(() => {
                    assert(runs.to_fetch === 2, 'The .to_fetch ran ' + runs.to_fetch + ' times')
                    done()
                }, 50)
            }, 300)
        })
    })
})

test(function uncallback (done) {
    try {
        var chokidar = require('chokidar')
    } catch (e) {
        console.warn('#### Yo!  You need to run "npm install chokidar"')
        process.exit(1)
    }

    var watchers = {}, watching = false
    function read_file (filename, cb) {
        fs.readFile(filename, function (err, result) {
            if (err) throw err
            else cb(null, result + '')
        })
    }

    read_file = bus.uncallback(read_file, {
        start_watching: (args, dirty, del) => {
            var filename = args[0]
            assert(!(filename in watchers), 'WTF... the file ' + filename + ' is already being watched?')
            watchers[filename] = chokidar.watch(filename)
            watchers[filename].on('ready', () => { watching = true })
            watchers[filename].on('change', () => { dirty() })
        },
        stop_watching: (json) => {
            filename = json[0]
            log('unwatching', filename)
            //watchers[filename].unwatch(filename)
            watchers[filename].close()
            delete watchers[filename]
        }})

    fs.writeFileSync('/tmp/blah', 'foo')

    bus.honk = 3
    var runs = 0
    bus(() => {
        runs++
        var result = read_file('/tmp/blah')
        log('read file as', JSON.stringify(result && result.substr(0,50)))
        //bus.forget(); return;
        if (bus.loading())
            log('Still loading!')
        else
            if (result == '1' || result == '2' || result == '3') {
                log('done. forgetting')
                bus.forget()
            }

        switch(runs) {
        case 1:
            assert(result == undefined); break
        case 2:
            assert(result == 'foo'); break
        case 3:
        case 4:
            assert(result == '1' || result == '2' || result == '3'); break;
        }
    })

    // Once it has read 'foo', and the watcher is ready, change the file, and
    // it reads the change.  Then it forgets, so later changes don't run it.
    wait_for(() => runs >= 2 && watching, () => {
        log('* MODIFY 1'); fs.writeFileSync('/tmp/blah', '1')
        wait_for(() => runs >= 3, () => {
            log('* MODIFY 2'); fs.writeFileSync('/tmp/blah', '2')
            setTimeout(() => {
                log('* MODIFY 3'); fs.writeFileSync('/tmp/blah', '3')
                setTimeout(() => {assert(runs < 4, 'There were ' + runs + ' runs'); done()}, 200)
            }, 200)
        })
    })
})

test(function readfile (done) {
    var b = require('../statebus')(),
        count = 0

    fs.writeFileSync('/tmp/blah', '1')
    b(() => {
        var r = b.read_file('/tmp/blah')
        log('Got', r, 'at count', count)
        switch(count++) {
        case 0:
            assert(r === undefined); break
        case 1:
            assert(r === '1'); break
        case 2:
            assert(r === '2'); b.forget(); break
        case 3:
            assert(false); break
        }
    })

    delay(300, () => {log('* MODIFY 2'); fs.writeFileSync('/tmp/blah', '2')})
    delay(300, () => {log('* MODIFY 3'); fs.writeFileSync('/tmp/blah', '3')})
    delay(200, () => {done()})
})

test(function proxies (done) {
    var bus = require('../statebus')()
    db = bus.sb
    db.foo.a = 3
    assert(db.foo.a == 3)
    db.foo.a = [1,3,5, 'hello']
    db.foo.a.push({key: 'bar', 4:4})

    // Todo: make sure that push() and splice() etc. trigger updates to
    // state properly.  They should trigger save() when they modify the
    // array, and not when they don't.

    log('Now foo is', db.foo)
    log('And bar is', db.bar)

    db.f = 3
    assert(bus.validate(bus.cache['f'], {key: 'f', _: 3}),
           bus.cache['f'], 'should be', {key: 'f', _: 3})
    assert(db.f === 3)

    db.g = [1,2,4,5]
    assert(bus.cache['g']._.length = 4)

    done()
})

test(function proxies2 (done) {
    var bus = require('../statebus')()
    var state = bus.state

    assert(state.array === undefined)
    assert(state.bar === undefined)

    state.array = []
    log('array:', state.array)
    assert(state.array.length === 0)
    state.array[0] = 1
    log('array:', state.array)
    assert(state.array.length === 1)
    state.bar = {}
    log('bar:', state.bar)
    state.bar = {a: 1}
    log('bar:', state.bar)
    assert(state.bar.a === 1)
    state.bar.a = state.array
    log('bar:', state.bar)
    state.array[1] = 2
    log('array:', state.array)
    log('bar:', state.bar)
    assert(state.bar.a[1] === 2,
           "Array ref didn't link.\n\t"
           + JSON.stringify(bus.cache.bar) + '\n\t'
           + JSON.stringify(bus.cache.array))

    state.undefining = undefined
    assert(state.undefining === undefined)
    state.undefining = {a: undefined}
    log('state.undefining =', state.undefining)
    // assert(state.undefining.a === undefined)
    // TODO: fix https://github.com/invisible-college/statebus/issues/34
    state.undefining = {}
    assert(!('a' in state.undefining))
    state.undefining.a = undefined
    assert('a' in state.undefining)
    assert(state.undefining.a === undefined)

    state.b = {a: undefined}
    assert('a' in state.b)
    assert(state.b.a === undefined)
    delete state.b.a
    // TODO: https://github.com/invisible-college/statebus/issues/34
    assert(!('a' in state.b))
    assert(state.b.a === undefined)

    return done()

    /*
      Things I want to test:

      - Setting nested items
      - Escaping their fields
      - Calling fetch on them
      - Converting state[..] to keyed objects internally
      - has() potentially doing a fetch, or loading()
      - set() returning a proxy object
      - console output
      - node AND chrome
      - having nice colors and distinctions and shit
    */

    state.foo = 3
    // This should set into _
    assert(bus.validate(bus.cache.foo,
                                {key: 'foo', _: 3}))


    state.foo = {a: 5}
    // This should set directly on it
    assert(bus.validate(bus.cache.foo,
                                {key: 'foo', a: 5}))
    state.foo.b = 6
    assert(bus.validate(bus.cache.foo,
                                {key: 'foo', b: 6}))

    state.bar = [3]
    state.foo = {a: 3, bar: state.bar}

    bus(() => {
        state.foo      // foo triggers re-render
        state.foo.bar  // bar triggers re-render
        state.foo.a    // triggers re-render too
    })

    // Getting a linked item should do a fetch
    bus(() => {
        state.bar
    })

    // Getting a normal property should do a fetch
})

test(function key_patterns (done) {
    bus('path/:pattern/stuff*').to_fetch = function (key, key_parts, t) {
        t.done({ key: key, key_parts, val: 3 })
    }
    
    bus.fetch_once('path/foo/stuff(yes:maam,okay)', (o) => {
        assert(o.val === 3)
        assert(o.key_parts.pattern === 'foo')
        done()
    })
})

test(function literal_patterns (done) {
    // Characters a regex would read as syntax match only themselves
    bus('literal.key(*').to_fetch = function (rest) { return {rest: rest} }
    assert(bus.fetch('literal.key(a:1)').rest === 'a:1)')
    assert(!bus.fetch('literalXkey(a:1)').rest)
    done()
})

test(function args_patterns (done) {
    // A pattern ending in () takes its key with a (...) on the end, which args
    // and kson both read as KSON, and leaves the plain key to its own handler
    bus('calls()').to_fetch = function (args, kson, rest) {
        return {args: args, kson: kson, rest: rest || null}
    }
    assert(bus.fetch('calls(n:1)').args.n === '1')
    assert(bus.fetch('calls(n:1)').kson.n === '1')
    assert(bus.fetch('calls(n:1)').rest === null)
    assert(JSON.stringify(bus.fetch('calls()').args) === '{}')
    assert(bus.fetch('calls').args === undefined)
    assert(bus.fetch('callsX(n:1)').args === undefined)

    // With a * before the (), the * part stops at the (, and the :foo parts
    // still arrive as key_parts
    bus('user/:id/sessions*()').to_fetch = function (key_parts, rest, args) {
        return {id: key_parts.id, rest: rest, args: args}
    }
    var o = bus.fetch('user/mike/sessions/upcoming(type:buddy)')
    assert(o.id === 'mike' && o.rest === '/upcoming' && o.args.type === 'buddy')
    assert(bus.fetch('user/mike/sessions').id === undefined)
    done()
})

test(function args_on_rerun (done) {
    // A handler re-running for one key gets that key's args, after its
    // pattern has matched other keys
    bus('asks()').to_fetch = function (args) {
        bus.fetch('asks_depend_on')
        return {who: args.who}
    }
    bus.fetch('asks(who:a)', () => {})
    bus.fetch('asks(who:b)', () => {})
    delay(10, () => bus.dirty('asks_depend_on'))
    delay(10, () => {
        assert(bus.cache['asks(who:a)'].who === 'a', 'asks(who:a) holds ' + bus.cache['asks(who:a)'].who)
        assert(bus.cache['asks(who:b)'].who === 'b')
        done()
    })
})

test(function kson (done) {
    bus('kson_stuff/foo/stuff()').to_fetch = function (key, kson, t) {
        t.done({
            key: key,
            kson: kson
        })
    }
    
    // Every value is text: positional ones at 0, 1 and on, named ones by
    // name, and lists as objects of their own
    bus.fetch_once('kson_stuff/foo/stuff(okay,yes:maam,page:(per:50,n:-2),name:Bob%2C%20Jr.,ids:(a,1),okay)', (o) => {
        assert(o.kson[0] === 'okay' && o.kson[1] === 'okay')
        assert(o.kson.yes === 'maam')
        assert(o.kson.page.per === '50' && o.kson.page.n === '-2')
        assert(o.kson.name === 'Bob, Jr.')
        assert(o.kson.ids[0] === 'a' && o.kson.ids[1] === '1')
        assert(bus.kson_stringify(o.kson) === '(okay,okay,ids:(a,1),name:Bob%2C%20Jr.,page:(n:-2,per:50),yes:maam)')

        // The items, before they're one object, keep every name, and its order
        var items = bus.kson_items('(a,tag:x,tag:y)')
        assert(items.length === 3 && items[1].name === 'tag' && items[2].value === 'y')
        assert(bus.kson_parse('(tag:x,tag:y)').tag === 'y')
        done()
    })
})

test(function only_one (done) {
    bus('only_one/*').to_fetch = function (k) {
        var id = k[k.length-1]
        return {selected: bus.fetch('selector').choice == id}
    }

    assert(!bus.fetch('only_one/1').selected)
    assert(!bus.fetch('only_one/2').selected)
    assert(!bus.fetch('only_one/3').selected)

    // Choose each one in turn, and wait for it to be selected
    bus.save({key: 'selector', choice: 1})
    wait_for(() => bus.fetch('only_one/1').selected, function () {
        assert(!bus.fetch('only_one/2').selected)
        assert(!bus.fetch('only_one/3').selected)

        bus.save({key: 'selector', choice: 2})
        wait_for(() => bus.fetch('only_one/2').selected, function () {
            assert(!bus.fetch('only_one/1').selected)
            assert(!bus.fetch('only_one/3').selected)

            bus.save({key: 'selector', choice: 3})
            wait_for(() => bus.fetch('only_one/3').selected, function () {
                assert(!bus.fetch('only_one/1').selected)
                assert(!bus.fetch('only_one/2').selected)
                done()
            })
        })
    })
})

test(function save_can_trigger_tofetch (done) {
    // bus.honk = true
    bus('save_trigger_tofetch').to_fetch =
        function (k, old) {
            old.yes = Math.random()
            return old
        }

    var obj
    var triggered = 0
    bus(() => {
        log('Aight! Fetching save_trigger_fetch')
        obj = bus.fetch('save_trigger_tofetch')
        if (bus.loading()) return
        triggered++
        log('Triggered', triggered, 'times', obj)

        // XXX todo: because of a bug in how to_fetch is handled, this triggers 4 times instead of 3
        assert(triggered <= 4)
        log('GGGGGGGGGGGG')
    })

    delay(30, () => { log('savin 1!'); obj.a = 1; bus.save(obj) })
    delay(30, () => { log('savin 2!'); obj.a = 2; bus.save(obj) })
    delay(30, done)
})

test(function dirty_without_handler (done) {
    // A key with no to_fetch holds nothing, but dirtying it still re-runs
    // whatever fetched it
    var runs = 0
    bus(() => { bus.fetch('dirty_without_handler'); runs++ })
    bus.dirty('dirty_without_handler')
    wait_for(() => runs === 2, () => {
        bus.dirty('dirty_without_handler')
        wait_for(() => runs === 3, () => {
            // And no more than that
            setTimeout(() => { assert(runs === 3, 'ran ' + runs + ' times'); done() }, 20)
        })
    })
})

test(function old_is_the_state_before_a_save (done) {
    // A to_save handler's old is the state as it was before the save, and it
    // stays that way once the save is done.  That holds however the saved
    // object came to be: a new object, as from a client, or the cached object
    // itself, changed in place, as code on the same bus often does.
    var seen = []
    bus('old_before/*').to_save = (obj, old, t) => {
        var before = old.n
        t.done(obj)
        seen.push([obj.key, before, old.n])
    }

    // A new object
    bus.save({key: 'old_before/new', n: 1})
    bus.save({key: 'old_before/new', n: 2})

    // The cached object, changed in place
    var cached = bus.fetch('old_before/cached')
    cached.n = 1; bus.save(cached)
    cached.n = 2; bus.save(cached)

    // A nested keyed object, saved within its parent, then changed in place
    bus.save({key: 'old_before/parent', child: {key: 'old_before/child', n: 1}})
    var child = bus.fetch('old_before/child')
    child.n = 2; bus.save(child)

    var expected = [['old_before/new', undefined, undefined],
                    ['old_before/new', 1, 1],
                    ['old_before/cached', undefined, undefined],
                    ['old_before/cached', 1, 1],
                    ['old_before/parent', undefined, undefined],
                    ['old_before/child', 1, 1]]
    assert(bus.deep_equals(seen, expected), 'old was ' + JSON.stringify(seen))
    done()
})

test(function to_fetch_can_change_old_and_return_it (done) {
    // A to_fetch handler can change old and return it as the new state, which
    // re-runs whatever fetched it
    var count = 0
    bus('changes_old').to_fetch = (old) => { old.n = ++count; return old }
    var seen = []
    bus(() => { seen.push(bus.fetch('changes_old').n) })
    bus.dirty('changes_old')
    wait_for(() => seen.length >= 2, () => {
        assert(bus.deep_equals(seen, [1, 2]), 'saw ' + JSON.stringify(seen))
        done()
    })
})

test(function rollback_savefire (done) {
    var count = 0
    var error = false
    var phase = 0
    
    function wait () { setTimeout(function () {
        assert(phase++ === 1)
        log('Firing wait')
        bus.save.fire({key: 'wait', count: count})
    }, 50) }
    bus('wait').to_fetch = wait

    // Initialize
    bus.save.fire({key: 'undo me', state: 'start'})
    
    // Now start the reactive function
    bus(function () {
        log('Reaction', ++count, 'starting with state',
            bus.fetch('undo me').state, 'and loading =', bus.loading())

        // Fetch something that we have to wait for
        var wait = bus.fetch('wait')

        // Save some middling state
        bus.save.fire({key: 'undo me', state: 'progressing'})

        if (count === 1 && !bus.loading()) {
            log('### Error! We should be loading!')
            error = true
        }
        log('Done with this reaction')
    })
    
    assert(!error)

    var state = bus.cache['undo me'].state
    log('After first reaction, the state is', state)
    assert(state === 'start', 'The state did not roll back.')

    // The state should still be "start" until 50ms
    setTimeout(function () {
        assert(bus.cache['undo me'].state === 'start')
        assert(phase++ === 0, phase)
    },
               40)

    // The state should finally progress, once the wait arrives
    wait_for(() => bus.cache['undo me'].state === 'progressing', function () {
        log('state is', bus.cache['undo me'].state)
        assert(phase++ === 2)
        bus('wait').to_fetch.delete(wait)
        assert(phase === 3)
        done()
    })
})

test(function rollback_del (done) {
    bus('wait forever').to_fetch = function () {} // shooting blanks
    bus.save.fire({key: 'kill me', alive: true})

    // First do a del that will roll back
    bus(function () {
        log('Doing a rollback on', bus.cache['kill me'])
        bus.fetch('wait forever')  // Never finishes loading
        bus.del('kill me')         // Will roll back
    })
    assert(bus.cache['kill me'].alive === true)

    // Now a del that goes through
    bus(function () {
        log('Doing a real delete on', bus.cache['kill me'])
        bus.del('kill me')         // Will not roll back
    })
    assert(!('kill me' in bus.cache))
    log('Now kill me is', bus.cache['kill me'])
    done()
})

test(function rollback_save (done) {
    var saves = []
    var all_done = false
    bus('candy').to_save = function (o) {saves.push(o); bus.save.fire(o)}
    bus('candy waits forever').to_fetch = function () {} // shooting blanks
    bus.save.fire({key: 'candy', flavor: 'lemon'})

    log('Trying some rollbacks starting with', bus.cache['candy'])

    // First do a save that will roll back
    bus(function () { if (all_done) return;
                      log('Doing a rollback on bananafied candy')
                      bus.fetch('candy waits forever')           // Never finishes loading
                      bus.save({key:'candy', flavor: 'banana'})  // Will roll back
                      log('...and the candy is', bus.cache['candy'])
                      //forget('candy')
                    })
    assert(bus.cache['candy'].flavor === 'lemon')
    assert(saves.length === 0)

    // Try rolling back another style of save
    bus(function () { if (all_done) return
                      log("Now we'll First we licoricize the", bus.cache['candy'])
                      bus.fetch('candy waits forever')           // Never finishes loading
                      var candy = bus.fetch('candy')
                      candy.flavor = 'licorice'
                      log('...the candy has become', bus.cache['candy'])
                      bus.save(candy)                            // Will roll back
                      log('...and now it\'s rolled back to', bus.cache['candy'])
                      bus.forget('candy')
                    })
    assert(bus.cache['candy'].flavor === 'lemon')
    assert(saves.length === 0)

    // Now a save that goes through
    bus(function () {
        log('Doing a real save on', bus.cache['candy'])
        bus.save({key:'candy', flavor: 'orangina'})  // Will go through
    })
    assert(bus.cache['candy'].flavor === 'orangina')
    assert(saves.length === 1, 'Saves.length 1 != '+saves.length)

    log('Now candy is', bus.cache['candy'])
    all_done = true
    done()
})

test(function rollback_abort (done) {
    var bus = require('../statebus')()
    bus('foo').to_save = (o, t) => {t.abort()}
    bus(()=> {
        var o = bus.fetch('foo')
        o.bar = 3
        bus.save(o)
    })
    setTimeout(() => {
        assert(!bus.cache.foo.bar)
        done()
    }, 40)
})

test(function loading_quirk (done) {
    // Make sure a function that called loading() gets re-run even
    // if the return from a fetch didn't actually change state

    // First define a delayed save.fire
    bus('wait a sec').to_fetch = function (k) {
        setTimeout(function () { bus.save.fire({key: k}) }, 50)
    }

    // Now run the test
    var loaded = false
    var num_calls = 0
    bus(function () {
        num_calls++
        log('called', num_calls, 'times')
        bus.fetch('wait a sec')
        loaded = !bus.loading()
    })

    // Finish, once we're loaded
    wait_for(() => loaded, function () {
        assert(num_calls == 2,
               'We got called '+num_calls+'!=2 times')
        done()
    })
})

// A reactive function is loading while a key it fetched in this run hasn't
// arrived yet.  These follow loading() as keys arrive.

test(function loading_ignores_keys_that_arrive_right_away (done) {
    // This key's to_fetch answers as soon as it's asked
    bus('right away').to_fetch = (k) => ({said: 'here'})

    var was_loading
    var funk = bus.reactive(function () {
        bus.fetch('right away')
        was_loading = bus.loading()
    })
    funk()
    assert(was_loading === false, 'A key that arrived right away left us loading')
    assert(!funk.loading())
    funk.forget()
    done()
})

test(function loading_until_a_key_arrives (done) {
    // This key's to_fetch answers 30ms after it's asked.  Right after it
    // answers, before our function runs again, we check that it isn't
    // loading anymore.
    var loading_on_arrival
    bus('arrives later').to_fetch = (k) => {
        setTimeout(() => {
            bus.save.fire({key: k, said: 'here'})
            loading_on_arrival = funk.loading()
        }, 30)
    }

    var runs = []
    var funk = bus.reactive(function () {
        runs.push({said: bus.fetch('arrives later').said, loading: bus.loading()})
    })
    funk()
    assert(funk.loading(), 'Not loading while the key is on its way')

    wait_for(() => runs.length >= 2, function () {
        assert(loading_on_arrival === false, 'Still loading right after the key arrived')
        assert.deepEqual(runs, [{said: undefined, loading: true}, {said: 'here', loading: false}])
        funk.forget()
        done()
    })
})

test(function loading_ends_when_a_key_arrives_unchanged (done) {
    // This key arrives with nothing in it, the same as the empty object we
    // had while waiting
    var loading_on_arrival
    bus('arrives empty').to_fetch = (k) => {
        setTimeout(() => {
            bus.save.fire({key: k})
            loading_on_arrival = funk.loading()
        }, 30)
    }

    var runs = 0
    var funk = bus.reactive(function () {
        runs++
        bus.fetch('arrives empty')
    })
    funk()

    wait_for(() => runs >= 2, function () {
        assert(loading_on_arrival === false, 'Still loading after the key arrived unchanged')
        assert(runs == 2, 'Ran ' + runs + ' times, not 2')
        funk.forget()
        done()
    })
})

test(function loading_waits_for_what_a_to_fetch_reads (done) {
    // The outer key is computed from the inner key, which arrives 30ms later
    bus('nested load/inner').to_fetch = (k) => {
        setTimeout(() => bus.save.fire({key: k, n: 5}), 30)
    }
    bus('nested load/outer').to_fetch = (k) => ({doubled: bus.fetch('nested load/inner').n * 2})

    var runs = []
    var funk = bus.reactive(function () {
        runs.push({doubled: bus.fetch('nested load/outer').doubled, loading: bus.loading()})
    })
    funk()
    assert(funk.loading(), 'Not loading while the key outer reads is on its way')

    wait_for(() => runs[runs.length - 1].doubled === 10, function () {
        assert(!funk.loading())
        assert.deepEqual(runs[runs.length - 1], {doubled: 10, loading: false})
        assert(runs.every((run) => run.loading || run.doubled === 10),
               'Saw outer before inner arrived, without loading: ' + JSON.stringify(runs))
        funk.forget()
        done()
    })
})

test(function saves_wait_until_loaded (done) {
    bus('slow input').to_fetch = (k) => {
        setTimeout(() => bus.save.fire({key: k, n: 3}), 30)
    }

    // This function saves what it computes from a key that takes a while
    var funk = bus.reactive(function () {
        bus.save({key: 'computed from slow input', n: bus.fetch('slow input').n * 10})
    })
    funk()

    // Its save waits until the key arrives
    var saved = () => bus.cache['computed from slow input'] && bus.cache['computed from slow input'].n
    assert(saved() === undefined, 'Saved ' + saved() + ' before the input arrived')
    wait_for(() => saved() === 30, function () {
        funk.forget()
        done()
    })
})

test(function loading_forgets_keys_from_the_last_run (done) {
    // A key that never arrives, and a switch for whether to read it
    bus('never arrives here').to_fetch = (k) => {}
    bus.save({key: 'read the slow key', yes: true})

    var funk = bus.reactive(function () {
        if (bus.fetch('read the slow key').yes)
            bus.fetch('never arrives here')
    })
    funk()
    assert(funk.loading())

    // Stop reading the key.  The next run doesn't fetch it, so that run
    // isn't loading.
    bus.save({key: 'read the slow key', yes: false})
    wait_for(() => !funk.loading(), () => {
        funk.forget()
        done()
    })
})

test(function two_functions_wait_for_the_same_key (done) {
    bus('shared slow key').to_fetch = (k) => {
        setTimeout(() => bus.save.fire({key: k, n: 1}), 30)
    }

    // The second asks while the first one's fetch is already on its way
    var first = bus.reactive(() => bus.fetch('shared slow key'))
    var second = bus.reactive(() => bus.fetch('shared slow key'))
    first()
    second()
    assert(first.loading() && second.loading(), 'Not both loading')

    wait_for(() => !first.loading() && !second.loading(), function () {
        first.forget()
        second.forget()
        done()
    })
})

test(function loading_lets_go_of_a_deleted_bus (done) {
    // A key on another bus that never arrives
    var other = require('../statebus')()
    other('never arrives').to_fetch = (k) => {}

    var funk = bus.reactive(() => other.fetch('never arrives'))
    funk()
    assert(funk.loading())

    // Once that bus is gone, we're not waiting on it anymore
    other.delete_bus()
    assert(!funk.loading(), 'Still loading a key on a bus that was deleted')
    funk.forget()
    done()
})

test(function requires (done) {
    try {
        require.resolve('sockjs') // Will throw error if not found
        require.resolve('websocket')
    } catch (e) {
        assert.fail('#### Yo!  You need to run "npm install sockjs websocket"')
    }
    log('Ok good, we have the goods.')
    done()
})

test(function default_route (done) {
    var b1 = require('../statebus')()
    var b2 = require('../statebus')()
    b1.shadows(b2)
    b2.save({key: 'foo', bar: 3})
    assert(b1.fetch('foo').bar)
    log(b1.fetch('foo'))
    log(b2.fetch('foo'))
    b1.delete('foo')
    log(b1.fetch('foo'))
    log(b2.fetch('foo'))
    assert(!b1.fetch('foo').bar)
    assert(!b2.fetch('foo').bar)
    done()
})

function setup_servers () {
    var port = 3000 + Math.floor(Math.random() * 1000)

    s = require('../statebus').serve({port, file_store: false})
    s.label = 's'
    log('Saving /far on server')
    s.save({key: 'far', away:'is this'})

    c = require('../statebus')()
    c.label = 'c'
    c.net_mount('/*', 'statei://localhost:' + port)

    s.save({key: 'users',
            all: [ {  key: 'user/1',
                      name: 'mike',
                      email: 'toomim@gmail.com',
                      admin: true,
                      pass: '$2a$10$Ti7BgAZS8sB0Z62o2NKsIuCdmU3q9xP7jexVccTcG19Y8qpBpl/1y' }

                   ,{ key: 'user/2',
                      name: 'j',
                      email: 'jtoomim@gmail.com',
                      admin: true,
                      pass: '$2a$10$Ti7BgAZS8sB0Z62o2NKsIuCdmU3q9xP7jexVccTcG19Y8qpBpl/1y' }

                   ,{ key: 'user/3',
                      name: 'boo',
                      email: 'boo@gmail.com',
                      admin: false,
                      pass: '$2a$10$4UTjzf5OOGdkrCEsT.hO/.csKqf7u8mZ23ZT6stamBAWNV7u5WJuu' } ] })

    return {s, c}
}


test(function setup_server (done) {
    var {s, c} = setup_servers()

    // s.honk = true
    // c.honk = true

    setTimeout(function () {
        log('Fetching /far on client')
        var count = 0
        c.fetch('/far', function (o) {
            log('cb !!!!!!!!! --- ^_^')
            c.fetch('/far')
            if (o.away === 'is this') {
                log('We got '+o.key+' from the server!')

                c.forget()
                assert(count++ === 0, "Forget didn't work.")

                setTimeout(function () {done()})
            }
        })
    }, 100)

    var matches = new Set()
    for (var k in s.busses) {
        log("Checking unique bus id", k, 'with name', s.busses[k].toString())
        assert(!matches.has(k), 'duplicate bus id ' + k)
        matches.add(k)
    }
})

test(function login (done) {
    var {s, c} = setup_servers()

    // If we haven't logged in within 2 seconds, it didn't work
    var gave_up = setTimeout(() => assert.fail('Never logged in'), 2000)

    //c.honk = true
    c(function () {
        var u = c.fetch('/current_user')
        log('Current user changed!', c.label, JSON.stringify(u))
        if (u.logged_in) {
            log('Yay! We are logged in as', u.user.name)
            assert(u.user.name === 'mike', 'Logged in as ' + u.user.name)
            clearTimeout(gave_up)
            forget()
            setTimeout(function () {done()}, 200)
        } else
            log("Ok... we aren't logged in yet.  We be patient.")
    })

    delay(200, () => {
        // c.honk = user0.honk = true
        var u = c.fetch('/current_user')
        u.login_as = {name: 'mike', pass: 'yeah'}
        log('Logging in')
        //s.honk = true
        c.save(u)
        log('Let\'s see if that login worked!!')
    })
})

test(function wrong_password (done) {
    var {s, c} = setup_servers()
    // s.honk = true; c.honk = true

    var u = c.fetch('/current_user')
    //assert(u.logged_in && u.user.name == 'mike')
    u.login_as = {name: 'j', pass: 'nah'}
    c.save(u)
    delay(500, () => {
        assert(!u.login_as, 'Aborted login needs to abort')
        log('Good, the login failed.')
        done()
    })
})

test(function create_account (done) {
    var {s, c} = setup_servers()
    var cu
    // c.honk = true
    // s.honk = false

    delay(500, () => {
        log('Logging in')
        cu = c.fetch('/current_user')
        cu.login_as = {name: 'mike', pass: 'yeah'}
        c.save(cu)
    })

    // Log out
    delay(500, () => {
        assert(c.fetch('/current_user').logged_in)
        log('Logging out')
        cu.logout = true; c.save(cu)
    })

    // Create bob and log in as bob
    delay(400, () => {
        log('Creating bob')
        assert(!cu.logged_in, '3 logged in')
        cu.create_account = {name: 'bob', email: 'b@o.b', pass: 'boob'}
        c.save(cu)

        log('Logging in as bob')
        delete cu.create_account
        cu.login_as = {name: 'bob', pass: 'boob'}
        c.save(cu)
    })

    // Log out
    delay(600, () => {
        assert(cu.logged_in)
        assert(cu.user.name === 'bob'
               && cu.user.email === 'b@o.b'
               && cu.user.pass === undefined
               && cu.user.key.match(/\/user\/.*/),
               'Bad user', cu)

        log('Now let\'s log out!')
        cu.logout = true; c.save(cu)
    })

    // Log back in as boob
    delay(600, () => {
        log('Logging back in as boob')
        assert(!cu.logged_in, 'Still logged in, as ' + cu.key)
        cu.login_as = {name: 'bob', pass:'boob'}
        c.save(cu)
    })
    
    delay(600, () => {
        assert(cu.logged_in)
        assert(cu.user.name === 'bob')
        done()
    })
})

test(function aborted_save_rolls_back_the_browser (done) {
    // Setup a server with a title that can't be Tacos
    var port = 4000 + Math.floor(Math.random() * 1000)
    var s = require('../statebus').serve({port, file_store: false, client: (client) => {
        client('title').to_save = (o, t) => {
            if (o.text === 'Tacos') return t.abort()
            s.save(o)
            t.done()
        }
        client.shadows(s)
    }})
    s.save({key: 'title', text: 'Cheese'})

    var c = require('../statebus')()
    c.net_mount('/*', 'statei://localhost:' + port)
    c.fetch('/title', function keep_open () {})
    var title = () => c.cache['/title'] && c.cache['/title'].text

    // Abort a change to the state the server sent us
    wait_for(() => title() === 'Cheese', () => {
        c.save({key: '/title', text: 'Tacos'})
        assert(title() === 'Tacos')
        wait_for(() => title() === 'Cheese', () => {

            // Then abort a change to state we saved ourselves
            c.save({key: '/title', text: 'Pizza'})
            wait_for(() => s.cache.title.text === 'Pizza', () => {
                c.save({key: '/title', text: 'Tacos'})
                assert(title() === 'Tacos')
                wait_for(() => title() === 'Pizza', done)
            })
        })
    })
})

test(function create_account_aborts_on_reserved_names (done) {
    var {s, c} = setup_servers()
    var has_account = (name) => s.fetch('users').all.some((user) => (user.key || user) === 'user/' + name)
    var create = (name) => c.save({key: '/current_user', create_account: {name: name, pass: 'yeah'}})

    // Try each name that isn't allowed, then one that is
    delay(500, () => {
        c.fetch('/current_user')
        create('tmp')
        create('tmp/7hK2mQx')
        create('mike/foo')
        create('tmpest')
    })

    delay(600, () => {
        assert(!has_account('tmp'))
        assert(!has_account('tmp/7hK2mQx'))
        assert(!has_account('mike/foo'))
        assert(has_account('tmpest'))
        done()
    })
})


function connections_helper (done, port, options) {
    // Setup a server
    var s = require('../statebus').serve({port: port,
                                          file_store: false,
                                          connections: options})
    s.label = 's'

    // Connect two clients
    var c1 = require('../statebus')()
    c1.label = 'c1'
    c1.ws_client('/*', 'statei://localhost:' + port)

    var c2 = require('../statebus')()
    c2.label = 'c2'
    c2.ws_client('/*', 'statei://localhost:' + port)

    // Load the basic connections
    c1.c = c1.fetch('/connection')
    c2.c = c2.fetch('/connection')
    c1.all = c1.fetch('/connections')

    wait_for(() => c1.c.id && c2.c.id, _=> {
        // Test
        log('c1.c:', c1.c)
        log('c2.c:', c2.c)
        log('all:', c1.all)

        // Load the connections inside
        c1.c1 = c1.fetch('/connection/' + c1.c.id)
        c1.c2 = c1.fetch('/connection/' + c2.c.id)
        c2.c1 = c2.fetch('/connection/' + c1.c.id)
        c2.c2 = c2.fetch('/connection/' + c2.c.id)

        wait_for(() => c1.c1.id && c1.c2.id && c2.c1.id && c2.c2.id, _=> {
            // Test
            assert(c1.validate(c1.c1, {key: 'string', client: 'string', id: 'string'}))
            log('c1.c1', JSON.stringify(c1.c1))
            log('c2.c2', JSON.stringify(c2.c2))
            assert(c1.c1.id === c1.c.id)
            assert(c1.c2.id === c2.c.id)
            assert(c2.c1.id === c1.c.id)
            assert(c2.c2.id === c2.c.id)

            // Modify a connection
            c1.c.foo = 'bar'; c1.save(c1.c)
            c2.c2.fuzz = 'buzz'; c2.save(c2.c2)

            // Everyone sees it
            wait_for(() => c1.c.foo === 'bar' && c1.c1.foo === 'bar' && c2.c1.foo === 'bar'
                           && c2.c.fuzz === 'buzz' && c2.c2.fuzz === 'buzz' && c1.c2.fuzz === 'buzz', _=> {

                // Modify someone else's connection
                c1.c2.fuzz = 'fart'; c1.save(c1.c2)
                c2.c1.free = 'willy'; c2.save(c2.c1)

                // Test
                if (options.edit_others)
                    wait_for(() => c1.c2.fuzz === 'fart' && c2.c2.fuzz === 'fart'
                                   && c1.c1.free === 'willy' && c2.c1.free === 'willy', _=> done())
                else
                    // The server aborts each edit, so it goes back to how it
                    // was for whoever made it, and the other never sees it
                    wait_for(() => c1.c2.fuzz !== 'fart' && c2.c1.free !== 'willy', _=> {
                        setTimeout(_=> {
                            assert(c2.c2.fuzz !== 'fart')
                            assert(c1.c1.free !== 'willy')
                            done()
                        }, 50)
                    })
            })
        })
    })

    // Todo: test the inclusion of users
}

test(function connections_1 (done) {
    connections_helper(done, 3951, {include_users: true, edit_others: true})
})

test(function connections_2 (done) {
    connections_helper(done, 3952, {include_users: false, edit_others: false})
})

test(function heartbeats (done) {
    var port = 3953
    var heartbeats = []
    var s = require('../statebus').serve({port: port, file_store: false,
                                          client: (c, conn) => conn.on('heartbeat', (heartbeat, arrived_late_by) => heartbeats.push({heartbeat, arrived_late_by}))})
    s.label = 's'
    s.heartbeat_interval = 100
    var connection = () => {
        var id = Object.keys(s.fetch('connections')).find((key) => key !== 'key')
        return s.fetch('connection/' + id)
    }

    // A browser that sends one heartbeat, and then not until it says so
    var from_server = 0
    var ws = new (require('websocket').w3cwebsocket)('ws://localhost:' + port + '/_connect_to_statebus_/websocket')
    ws.onmessage = (event) => { if (JSON.parse(event.data).heartbeat) from_server++ }
    ws.onopen = () => ws.send(JSON.stringify({heartbeat: true}))

    delay(500, () => {
        assert(from_server >= 2, 'got ' + from_server + ' heartbeats from the server')
        assert(connection().alive === false, 'still alive once its heartbeats stopped')
        ws.send(JSON.stringify({heartbeat: true, sorry_im_late: {by: 300, because: 'busy'}}))
    })
    delay(50, () => {
        assert(connection().alive === undefined, 'not alive again after a heartbeat came')
        assert(heartbeats.length === 2 && heartbeats[1].heartbeat.sorry_im_late.by === 300
               && heartbeats[1].arrived_late_by > 300, 'heartbeats: ' + JSON.stringify(heartbeats))
        ws.close()
        done()
    })
})

test(function flashbacks (done) {
    // We have an echo canceler.  If you save state, it shouldn't send the
    // same state back to you, but it should send it to everyone else.  But if
    // the state is changed in a to_save handler, it *should* send you
    // changes.

    var port = 3873

    // Setup a server
    var s = require('../statebus').serve({port: port, file_store: false})
    s.label = 's'

    s('x').to_save = (o, t) => {
        log('Saving x with', o)
        o.x++        // Change the value of o.x a little
        t.done(o)
    }

    // Connect two clients
    var c1 = require('../statebus')()
    c1.label = 'c1'
    c1.ws_client('*', 'statei://localhost:' + port)

    var c2 = require('../statebus')()
    c2.label = 'c2'
    c2.ws_client('*', 'statei://localhost:' + port)
    
    c1.x = c1.fetch('x')
    c2.x = c2.fetch('x')

    // Change stuff, once both clients have x from the server
    wait_for(() => !c1.pending_fetches.x && !c2.pending_fetches.x, _=> {
        c1.x.x = 1
        c1.save(c1.x)

        // Test stuff
        wait_for(() => c1.x.x === 2 && c2.x.x === 2, _=> {
            log('complete!', c1.x, c2.x)
            done()
        })
    })
})

test(function common_time (done) {
    var b = require('../statebus')()
    b.label = 'bus'
    b.honk = 3

    // Define a `front' that proxies for `back'
    b('front').to_fetch = () => {
        var copy = b.clone(b.fetch('back'))
        copy.key = 'front'
        return copy
    }
    b('front').to_save = (o, t) => {
        var copy = b.clone(o)
        copy.key = 'back'

        if (copy.special)
            copy.alert = true

        b.save.sync(copy)
    }

    // Register a handler to see how things change
    var i = 0
    b(() => {
        var front = b.fetch('front')
        log('Looks like front is currently', front, b.versions.front, '!')

        // Test it!
        var expected_vals = [undefined, 'bar1', 'bar2', 'bar3']
        var expected_vers = ['bus0', 'bus1', 'x2', 'x3']
        assert(expected_vals[i] === front.val)
        i++

        // End it
        if (i === 3) b.forget()
    })

    // Now let's make sure echoes don't go through to a client editing text
    var j = 0
    var client = (front) => {
        log('Client got a front', front, b.versions.front, '!')

        // Test it!
        var expected_vals = [undefined, 'foo1', 'foo4']
        var expected_vers = ['_', 'y1', 'y4']
        assert(expected_vals[j] === front.val)
        j++
    }

    // Run each step, and wait until its change goes through before the next
    var version = _=> b.versions.front
    function run_steps (steps) {
        if (steps.length === 0) return done()
        var [change, gone_through] = steps[0]
        change()
        wait_for(gone_through || (_=> true), _=> run_steps(steps.slice(1)))
    }
    run_steps([
        // Make changes through front
        [_=> b.save({key: 'front', val: 'bar1'}),                  _=> i === 2],
        [_=> b.save({key: 'front', val: 'bar2'}, {version: 'x2'}), _=> version() === 'x2'],
        [_=> b.save({key: 'front', val: 'bar2'}, {version: 'x2.2'})],  // Changes nothing
        [_=> b.save({key: 'front', val: 'bar3'}, {version: 'x3'}), _=> version() === 'x3'],
        [_=> b.save({key: 'front'}, {version: '_'}),               _=> version() === '_'],

        [_=> log('Now trying with a client.')],

        // Make a couple changes.  These should go through.
        [_=> b.fetch('front', client),                             _=> j === 1],
        [_=> b.save({key: 'front', val: 'foo1'}, {version: 'y1'}), _=> j === 2],

        // Now make some changes that the client has already seen
        [_=> {
            client.has_seen(b, 'front', 'y2')
            b.save({key: 'front', val: 'foo2'}, {version: 'y2'})
        },                                                         _=> version() === 'y2'],
        [_=> {
            client.has_seen(b, 'front', 'y3')
            b.save({key: 'front', val: 'foo3', special: true}, {version: 'y3'})
        },                                                         _=> version() === 'y3'],

        // And one it hasn't seen again
        [_=> b.save({key: 'front', val: 'foo4'}, {version: 'y4'}), _=> j === 3],
    ])
})

test(function fetch_right_after_save_calls_once (done) {
    // Save a key, and fetch it before clean() runs
    var calls = []
    function cb (o) { calls.push(o.n) }
    bus.save({key: 'just saved', n: 1})
    bus.fetch('just saved', cb)

    // Let clean() run, and check that it doesn't call us a second time
    setTimeout(() => {
        assert.deepEqual(calls, [1], 'Called with ' + JSON.stringify(calls))
        bus.forget('just saved', cb)
        done()
    }, 50)
})

test(function closed_net_mount_stops_retrying (done) {
    // Nothing listens on port 1, so the socket never opens, and this fetch
    // waits in the outbox with a retry timer running
    var c = require('../statebus')()
    var mount = c.net_mount('/*', 'statei://localhost:1')
    c.fetch('/anything')
    mount.close()

    // Count the retries over the next second
    var retries = 0
    var real_setTimeout = setTimeout
    setTimeout = function (f) {
        if (f.name == 'flush_outbox') retries++
        return real_setTimeout.apply(this, arguments)
    }
    real_setTimeout(function () {
        setTimeout = real_setTimeout
        assert(retries == 0, 'flush_outbox retried ' + retries + ' times after close()')
        done()
    }, 1000)
})

test(function extend_reaction (done) {
    var forgotten = []
    function record_forget (key) { forgotten.push(key) }
    bus('extended/*').to_forget = record_forget

    // Reads two keys, and reacts to a change by leaving its re-run for
    // later, the way client.js waits for an animation frame.  The re-run
    // reads only one of the keys.
    var rerun, reading_b = true
    var funk = bus.reactive(function () {
        if (funk.called_directly) {
            bus.fetch('extended/a')
            if (reading_b) bus.fetch('extended/b')
        } else
            rerun = bus.extend_reaction(function () {
                reading_b = false
                funk()
            })
    })
    funk()
    bus.save({key: 'extended/a', n: 1})

    // While the re-run waits, nothing is forgotten
    setTimeout(function () {
        assert(rerun, 'The change did not start a reaction')
        assert(forgotten.length == 0, 'Forgot ' + forgotten + ' before the re-run')
        rerun()

        // Within a second after it, the key it stopped reading is forgotten
        setTimeout(function () {
            assert.deepEqual(forgotten, ['extended/b'])
            funk.forget()
            bus('extended/*').to_forget.delete(record_forget)
            done()
        }, 1100)
    }, 400)
})


// The following tests are unfinished
if (false) {
    test(function email_read_permissions (done) {
        var phase = -1
        var u, user1, user2, user3
        var tmp1

        var states = function () { return [
            // Phase 0
            [true,
             function () {
                 log('Logging in as mike')
                 //s.honk=true
                 u.login_as = {name: 'mike', pass: 'yeah'}; c.save(u)
             }],

            // Phase 1
            // Logged in as mike
            [(u.logged_in
              && u.user.name === 'mike'
              && u.user.key === '/user/1'

              // We can see our email
              && u.user.email
              && user1.email

              // We can't see other emails
              && !user2.email
              && !user3.email),

             function () {
                 !tmp1 && log('Logging in as j')
                 setTimeout(function () {
                     if (tmp1) return
                     tmp1 = true
                     log('Firing the actual j login')
                     //s.userbus.honk = true
                     u.login_as = {name: 'j', pass: 'yeah'}; c.save(u)
                     log('We just logged in as j. now user is:', u.user.name)
                 }, 10)
             }],

            // Phase 2
            // Logged in as j
            [(u.logged_in
              && u.user.name === 'j'
              && u.user.key === '/user/2'

              // We can see j's email
              && u.user.email
              && user2.email

              // We can't see other emails
              && !user1.email
              && !user3.email),

             // That's all, Doc
             function () { log("That's all, Doc."); setTimeout(function () {done()}) }]
        ]}

        c('/current_user').on_save = function (o) {
            //if (o.user && o.user.name === 'j') {
            // log(s.userbus.deps('/current_user'))
            // log(s.userbus.deps('/user/2'))
            //}
        }
        c('/user/*').on_save = function (o) {
            //log('-> Got new', o.key, o.email ? 'with email' : '')
        }
        c('/current_user').on_save = function (o) {
            //log('-> Got new /current_user')
        }
        c(function loop () {
            u = c.fetch('/current_user')
            user1 = c.fetch('/user/1')
            user2 = c.fetch('/user/2')
            user3 = c.fetch('/user/3')
            var st = states()

            if (phase===1)
                log('\n\tcurr u:\t',u.user, '\n\t1:\t', user1,'\n\t2:\t', user2,'\n\t3:\t', user3)

            if (phase >= st.length) {
                loop.forget()
                return
            }

            if (phase + 1 < st.length && st[phase + 1][0]) {
                phase++
                log()
                log('## Shifting to phase', phase)
            }
            
            //log('Phase', phase, 'logged_in:', u.logged_in && u.user.name)
            st[phase][1]()
        })
    })

    test(function closet_space (done) {
        var s = require('../statebus').serve({port: 3949,
                                              file_store: false,
                                              client: (c)=>{c.honk=true}})
        s.label = 's'

        var c = require('../statebus')()
        c.label = 'c'
        c.ws_client('/*', 'statei://localhost:3949')

        // Make stuff as user A
        var cu = c.fetch('/current_user')
        c.save({key: '/current_user', create_account: {name: 'a', pass: 'a'}})
        c.save({key: '/current_user', login_as: {name: 'a', pass: 'a'}})
        var a_closet = c.fetch('/user/a/foo')
        var a_private = c.fetch('/user/a/private/foo')

        delay(400, () => {
            c.save({key: '/user/a/foo', _: 3})
            c.save({key: '/user/a/private/foo', _: 4})
        })

        // User A can see it
        delay(450, ()=> {
            log('1. Now curr user is', cu)
            assert(cu.logged_in == true, 'not logged in')
            log('closet is', a_closet)
            assert(a_closet._ === 3, 'closet not right')
            assert(a_private._ === 4, 'private not right')

            // Set up User B
            c.save({key: '/current_user', create_account: {name: 'b', pass: 'b'}})
            c.save({key: '/current_user', login_as: {name: 'b', pass: 'b'}})
        })

        // User B can't see private stuff
        delay(450, ()=> {
            log('3. Now curr user is', cu)
            log('closet is', {closet:a_closet, private:a_private})
            assert(a_closet._ === 3, 'A\'s closet is not visible')
            assert(a_private._ !== 4, 'damn can still see private')

            // User B tries editing the first closet
            a_closet._ = 5; c.save(a_closet)
        })

        // User B could not edit that
        delay(350, ()=> {
            assert(a_closet._ === 3, 'damn he could edit it')
        })

        delay(50, ()=>done())
    })


    test(function ambiguous_ordering (done) {
        // Not fully implemented yet

        /*
          Let's save within an on-save handler.  Which will trigger
          first... the dirty(), or the new save()?  Hm, do we really
          care?
        */

        var user = 3
        bus('user').to_fetch =
            function (k) {
                return {user: user}
            }

        bus('user').to_save =
            function (o) {
                if (o.funny)
                    bus.save({key: 'user', user: 'funny'})

                user = o.user
                bus.dirty('user')
            }

        log("Eh, nevermind.")
        done()
    })
}
run_tests()