# Logic Tutor

A chat tutor for the book, in the same interface as Argument Feedback. A student picks a chapter, then asks a question, works on one of the book's exercises, or asks to be quizzed. It uses Haiku through UMW's nebulaONE, by way of the relay in `writingfeedback/proxy/`.

## When it gives an answer

The tutor asks questions first. It gives the answer to a problem only after the student has made three honest attempts and worked through its questions. Two things enforce this:

- The instructions in `tutor-prompts.js` say what counts as an honest attempt. The model judges that.
- The relay counts the student's messages. Before the third, it tells the model that no answer may be given in this reply.

To change the number, edit `attemptsBeforeAnswer` in `tutor-core.js` and redeploy the relay. The tutor never writes a response to a Writing Prompt.

## Files

- `index.html`: the page. `?chapter=9` or `?exercise=ex-ch9-s01-02` in the address opens that chapter or exercise.
- `tutor-core.js`: limits, the conversation check, reply formatting, and the saved conversation.
- `tutor-prompts.js`: the tutor's instructions. Only the relay uses it.
- `tutor-index.js`, `tutor-book.js`: generated from the book. The page loads the first. Only the relay loads the second, which has the chapter text and the Selected Solutions.
- `logic-tests.js`: run `node logictutor/logic-tests.js`. It also tests the relay, with a stand-in for nebulaONE.

## After the book changes

```
node book/scripts/build-tutor-data.js
cd writingfeedback/proxy && npx wrangler deploy
```

The tests fail while the generated files are out of date.
