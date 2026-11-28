const express = require("express"); //loads the Express package. require means import this code.
const app = express(); //creates your application. app is the object you attach routes to.

/* 
app.get("/" : is a route, when a GET request arrives at /, run the function.
(req, res) => { ... } is an arrow function, a short way to write a function. Express calls it for you and hands in two things: req (the request: what the user sent) and res (the response: your tool for replying).
*/
app.get("/", (req, res) => {
  res.send("Hello, world!");
});

app.get("/about", (req, res) => {
  res.send("Hello, This is the about Page!");
});

app.get("/hello/:name", (req, res) => {
  res.send("Hello " + req.params.name);
});

app.get("/data", (req, res) => {
  res.json({ message: "hi", number: 42 });
});

app.get("/google", (req, res) => {
  res.redirect("https://google.com");
});
/*
app.listen(3000, ...) starts the server and makes it listen on port 3000. A port is like a door number on your computer. The function inside runs once when the server is ready.
*/
app.listen(3000, () => {
  console.log("Server running on http://localhost:3000");
});
