# Notes

Where things stand and why they are the way they are. The README has the results.

## Numbers behind the choices

- 166,700 annotated neurons. The 5-contact cut-off keeps 6.2 of 25.6 million connections and 72% of the contacts.
- 0.15 mV per contact was picked from 0.08, 0.15 and 0.275. Shiu et al. use 0.275 on FlyWire, which counts fewer contacts per connection.
- The 0.05 mV threshold rise per spike (500 ms decay) was picked so that every loop ends after its input stops. Cleaning outlasts the touch by about a second.
- Adding bitter cells (LB1a-d) to sugar takes MN9 from 75 Hz to 0. One seed, not in the tests.
- Smell reaches no steering neuron by itself, only DNb05 weakly. That is why turning toward fruit is in the "added by me" column.
- Leg motor neurons stay between 0 and 12 Hz, so the wiring alone does not walk.
- flygym's demo steps 36 times per second. The steps are slowed to 11, as in its own recording of a real fly.
- Physics steps are 0.2 ms. 0.1 ms walks the same and takes 1.9 times as long. At 0.5 ms the body sinks.
- flygym's `ball_flybody_clip` comes from inverse kinematics, so the walking test uses the spotlight clip.

## Known limits

- After landing he can jump again at once if the berry is still rolling toward him.
- About 33 cells keep firing after a visual input ends.
- MN9 answers on one side only in this dataset, so the louder of the two counts.

## Ideas

Real vision through the 1,500 lens columns, leg taste, a landing that slows down before the table, and a comparison of how he spends his time against recordings of freely moving flies.
